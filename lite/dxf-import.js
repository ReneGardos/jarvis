// DXF fra andre CAD-programmer (AutoCAD, BricsCAD, LibreCAD, ArchiCAD-eksport …) → redigerbar Jarvis-model.
// Rene funktioner (testes i node): læs LINE/LWPOLYLINE/POLYLINE/TEXT, find vægge som par af parallelle streger,
// huller i væglinjerne bliver til døre og vinduer. Kun akseparallelle vægge (som resten af Jarvis' CAD).
import { validateModel } from "./cad.js";
import { bueVaegge, pilGennem } from "./bue-vaeg.js";

const UNIT_MM = { 0: 1, 1: 25.4, 2: 304.8, 4: 1, 5: 10, 6: 1000 };       // $INSUNITS → mm (0 = ukendt → gæt)
const WALL_LAYER = /(^|[^a-z])(wall|walls|væg|vaeg|vægge|vaegge|mur|a-wall|ydervæg|indervæg)/i;
const SKIP_LAYER = /dim|mål|maal|text|tekst|hatch|skravur|møbel|mobel|furn|inventar|akse|axis|grid/i;
const IKKE_LAG = /opening|åbning|dim|mål|maal|hatch|skravur|akse|axis|grid|defpoints|^0$/i, lagNavn = (n) => String(n || "DXF").trim().slice(0, 40) || "DXF";   // mål og skravering fra andre programmer bliver til tusindvis af løse streger – de springes over
const DOOR_LAYER = /door|dør|doer|dor\b/i, WINDOW_LAYER = /window|vindue|win\b/i;

/** Affin afbildning [a,b,c,d,e,f]: x' = a·x + c·y + e, y' = b·x + d·y + f. */
const ID = [1, 0, 0, 1, 0, 0], gange = (M, N) => [M[0] * N[0] + M[2] * N[1], M[1] * N[0] + M[3] * N[1], M[0] * N[2] + M[2] * N[3], M[1] * N[2] + M[3] * N[3], M[0] * N[4] + M[2] * N[5] + M[4], M[1] * N[4] + M[3] * N[5] + M[5]], paa = (M, x, y) => [M[0] * x + M[2] * y + M[4], M[1] * x + M[3] * y + M[5]];
const rens = (t) => t.replace(/\\U\+([0-9a-f]{4})/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/\\P/g, " ").replace(/\\S([^;^#/]*)[\^#/]([^;]*);/g, "$1/$2").replace(/\\[A-Za-z][^;\\{}]*;/g, "").replace(/\\[~]/g, " ").replace(/%%[dD]/g, "°").replace(/%%[cC]/g, "Ø").replace(/%%[pP]/g, "±").replace(/%%[uUoO]/g, "").replace(/[{}]/g, "").replace(/\s+/g, " ").trim();
/** Punkter på en B-spline (de Boor), også med vægte. */
export function splinePunkter(grad, knob, P, W, n = 0) {
  const m = P.length; if (m < 2) return P; const p = Math.min(grad || 3, m - 1), K = knob.length === m + p + 1 ? knob : Array.from({ length: m + p + 1 }, (_, i) => Math.max(0, Math.min(m - p, i - p))), a = K[p], b = K[m], N = n || Math.min(200, Math.max(12, (m - p) * 8)), ud = [];
  for (let q = 0; q <= N; q++) { const u = q === N ? b - (b - a) * 1e-9 : a + ((b - a) * q) / N; let k = p; while (k < m - 1 && u >= K[k + 1]) k++; const D = Array.from({ length: p + 1 }, (_, i) => { const c = P[i + k - p], w = W?.[i + k - p] || 1; return [c[0] * w, c[1] * w, w]; }); for (let r = 1; r <= p; r++) for (let i = p; i >= r; i--) { const lo = K[i + k - p], hi = K[i + 1 + k - r], t = hi > lo ? (u - lo) / (hi - lo) : 0; D[i] = D[i].map((v, z) => (1 - t) * D[i - 1][z] + t * v); } ud.push([D[p][0] / D[p][2], D[p][1] / D[p][2]]); }
  return ud;
}
/** Bue mellem to punkter fra en polylinje (bulge = tan af en fjerdedel af vinklen). */
function buepunkter(a, b, g) { const v = 4 * Math.atan(g), l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (!l || Math.abs(g) < 1e-4) return [b]; const h = (l / 2) * ((1 - g * g) / (2 * g)), c = [(a[0] + b[0]) / 2 - ((b[1] - a[1]) / l) * h, (a[1] + b[1]) / 2 + ((b[0] - a[0]) / l) * h], a0 = Math.atan2(a[1] - c[1], a[0] - c[0]), r = Math.hypot(a[0] - c[0], a[1] - c[1]), n = Math.max(2, Math.ceil(Math.abs(v) / (Math.PI / 12))); return Array.from({ length: n }, (_, i) => (i === n - 1 ? b : [c[0] + r * Math.cos(a0 + (v * (i + 1)) / n), c[1] + r * Math.sin(a0 + (v * (i + 1)) / n)])); }

/**
 * DXF-tekst → { units, lines, texts, circles, arcs, inserts, skjulte }. Tåler CRLF og R12/R2000+.
 * Blokke (også i hinanden, skaleret, drejet, spejlet og i rækker) foldes ud; polylinjer med buer, ellipser og splines bliver til korte streger.
 * Slukkede og frosne lag og layout-fanerne springes over. Dele fra en blok har { blk: navn, ins: nr }.
 */
export function parseDXF(text) {
  const t0 = String(text || ""); if (/^AC10\d\d/.test(t0)) throw new Error("Det er en DWG-fil. Gem den som DXF i AutoCAD eller BricsCAD (Gem som → DXF), så kan jeg læse den."); if (/^AutoCAD Binary DXF/.test(t0)) throw new Error("DXF-filen er gemt binært. Gem den som almindelig DXF (ASCII), så kan jeg læse den.");
  const rows = t0.split(/\r?\n/), pairs = []; for (let i = 0; i + 1 < rows.length; i += 2) pairs.push([parseInt(rows[i].trim(), 10), rows[i + 1].replace(/\s+$/, "")]);
  let units = 0, section = "", ent = null, blok = null; const model = [], blokke = new Map(), skjult = new Set();
  const luk = () => { if (!ent) return; const e = ent; ent = null; if (section === "TABLES") { if (e.t === "LAYER" && (parseFloat(e.v[62]?.[0]) < 0 || parseInt(e.v[70]?.[0] || "0", 10) & 1)) skjult.add(e.v[2]?.[0]); return; }
    if (section === "BLOCKS") { if (e.t === "BLOCK") { blok = { navn: e.v[2]?.[0] || "", x: parseFloat(e.v[10]?.[0]) || 0, y: parseFloat(e.v[20]?.[0]) || 0, E: [] }; blokke.set(blok.navn, blok); } else if (e.t === "ENDBLK") blok = null; else blok?.E.push(e); return; } model.push(e); };
  for (let i = 0; i < pairs.length; i++) {
    const [c, v] = pairs[i];
    if (c === 0) { luk(); if (v === "SECTION") { section = pairs[i + 1]?.[1] || ""; continue; } if (v === "ENDSEC") { section = ""; continue; } if (section === "ENTITIES" || section === "BLOCKS" || section === "TABLES") ent = { t: v, v: {}, r: [] }; continue; }
    if (section === "HEADER" && c === 9 && v === "$INSUNITS") { units = parseInt(pairs[i + 1]?.[1] || "0", 10) || 0; continue; }
    if (ent) { (ent.v[c] ||= []).push(v); if (ent.t === "LWPOLYLINE") ent.r.push([c, v]); }
  }
  luk();
  const lines = [], texts = [], circles = [], arcs = [], inserts = []; let nr = 0, antal = 0; const LOFT = 150000;
  const fold = (E, M0, arv, blk, ins, dyb) => {
    let poly = null;
    for (const e of E) {
      if (antal > LOFT) return; const g = (c) => e.v[c]?.[0], n = (c, d = 0) => { const x = parseFloat(g(c)); return Number.isFinite(x) ? x : d; }, L0 = g(8) || "0", layer = L0 === "0" && arv ? arv : L0, x = blk ? { blk, ins } : {};
      if (g(67) === "1" || skjult.has(L0)) continue; antal++; nr++;   // stregerne fra samme polylinje får samme nummer, så de kan samles igen
      const M = n(230, 1) < 0 && e.t !== "LINE" && e.t !== "SPLINE" && e.t !== "ELLIPSE" ? gange(M0, [-1, 0, 0, 1, 0, 0]) : M0, ens = Math.abs(M[0] * M[2] + M[1] * M[3]) < 1e-6 * Math.abs(M[0] * M[3] - M[1] * M[2] || 1) && Math.abs(Math.hypot(M[0], M[1]) - Math.hypot(M[2], M[3])) < 1e-6 * Math.hypot(M[0], M[1]), sk = Math.hypot(M[0], M[1]), spejl = M[0] * M[3] - M[1] * M[2] < 0;
      const kaede = (P, lukket) => { const Q = P.map((p) => paa(M, ...p)); if (lukket && Q.length > 2) Q.push(Q[0]); for (let i = 0; i + 1 < Q.length; i++) lines.push({ layer, a: Q[i], b: Q[i + 1], p: nr, ...x }); };
      if (e.t === "LINE") lines.push({ layer, a: paa(M, n(10, NaN), n(20, NaN)), b: paa(M, n(11, NaN), n(21, NaN)), ...x });
      else if (e.t === "CIRCLE") { const c = paa(M, n(10, NaN), n(20, NaN)); if (ens) circles.push({ layer, x: c[0], y: c[1], r: n(40) * sk, ...x }); else kaede(Array.from({ length: 36 }, (_, i) => [n(10) + n(40) * Math.cos((i * Math.PI) / 18), n(20) + n(40) * Math.sin((i * Math.PI) / 18)]), true); }
      else if (e.t === "ARC") { const c = paa(M, n(10, NaN), n(20, NaN)), rot = (Math.atan2(M[1], M[0]) * 180) / Math.PI; if (ens) arcs.push({ layer, x: c[0], y: c[1], r: n(40) * sk, a0: spejl ? rot - n(51) : rot + n(50), a1: spejl ? rot - n(50) : rot + n(51), ...x }); else { const sw = ((((n(51) - n(50)) % 360) + 360) % 360 || 360) * (Math.PI / 180), a = (n(50) * Math.PI) / 180; kaede(Array.from({ length: 19 }, (_, i) => [n(10) + n(40) * Math.cos(a + (sw * i) / 18), n(20) + n(40) * Math.sin(a + (sw * i) / 18)])); } }
      else if (e.t === "ELLIPSE") { const ax = [n(11), n(21)], f = n(40, 1), a = n(41, 0), b = n(42, 2 * Math.PI), hel = Math.abs(b - a) > 2 * Math.PI - 0.01, N = 36; kaede(Array.from({ length: hel ? N : N + 1 }, (_, i) => { const v = a + ((b - a) * i) / N; return [n(10) + ax[0] * Math.cos(v) - ax[1] * f * Math.sin(v), n(20) + ax[1] * Math.cos(v) + ax[0] * f * Math.sin(v)]; }), hel); }
      else if (e.t === "SPLINE") { const F = (c) => (e.v[c] || []).map(Number), X = F(10), Y = F(20), fx = F(11), fy = F(21); if (X.length > 1) kaede(splinePunkter(n(71, 3), F(40), X.map((v, i) => [v, Y[i]]), F(41))); else if (fx.length > 1) kaede(fx.map((v, i) => [v, fy[i]])); }
      else if (e.t === "LWPOLYLINE") { const P = []; for (const [c, v] of e.r) { if (c === 10) P.push([parseFloat(v), NaN, 0]); else if (P.length && c === 20) P[P.length - 1][1] = parseFloat(v); else if (P.length && c === 42) P[P.length - 1][2] = parseFloat(v) || 0; } polyl(P, (parseInt(g(70) || "0", 10) & 1) === 1, kaede); }
      else if (e.t === "POLYLINE") poly = { lukket: (parseInt(g(70) || "0", 10) & 1) === 1, P: [], kaede, net: parseInt(g(70) || "0", 10) & 80 };
      else if (e.t === "VERTEX" && poly) { if (!(parseInt(g(70) || "0", 10) & 16)) poly.P.push([n(10), n(20), n(42)]); }
      else if (e.t === "SEQEND") { if (poly && !poly.net) polyl(poly.P, poly.lukket, poly.kaede); poly = null; }
      else if (e.t === "TEXT" || e.t === "MTEXT" || (e.t === "ATTRIB" && !(parseInt(g(70) || "0", 10) & 1))) { const t = rens((e.v[3] || []).join("") + (g(1) || "")), midt = e.t !== "MTEXT" && (n(72) || n(73)) && g(11) != null, p = paa(e.t === "ATTRIB" ? ID : M, midt ? n(11) : n(10), midt ? n(21) : n(20)); if (t) texts.push({ layer, x: p[0], y: p[1], h: n(40) * sk, text: t, ...x }); }
      else if (e.t === "INSERT") {
        const navn = g(2) || "", B = blokke.get(navn); if (!B || dyb > 8 || /^\*D/i.test(navn)) continue; const a = (n(50) * Math.PI) / 180, sx = n(41, 1) || 1, sy = n(42, 1) || 1, kol = Math.min(200, Math.max(1, n(70, 1))), rk = Math.min(200, Math.max(1, n(71, 1))), R = [Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), n(10), n(20)];
        for (let i = 0; i < kol; i++) for (let j = 0; j < rk; j++) { const T = gange(gange(gange(M, R), [1, 0, 0, 1, i * n(44), j * n(45)]), [sx, 0, 0, sy, -B.x * sx, -B.y * sy]), id = ins || inserts.length + 1, p = paa(T, B.x, B.y); if (!ins) inserts.push({ navn, layer, x: p[0], y: p[1], rot: n(50) }); fold(B.E, T, layer === "0" ? (/^\*/.test(navn) ? "" : navn) : layer, blk ? `${blk}/${navn}` : navn, id, dyb + 1); }
      }
    }
  };
  function polyl(P, lukket, kaede) { P = P.filter((p) => Number.isFinite(p[0]) && Number.isFinite(p[1])); if (P.length < 2) return; const ud = [[P[0][0], P[0][1]]]; for (let i = 0; i + 1 < P.length; i++) ud.push(...buepunkter(P[i], [P[i + 1][0], P[i + 1][1]], P[i][2] || 0)); const s = P[P.length - 1]; if (lukket && s[2]) { ud.push(...buepunkter(s, [P[0][0], P[0][1]], s[2])); kaede(ud); } else kaede(ud, lukket); }
  fold(model, ID, "", "", 0, 0);
  return { units, lines: lines.filter((l) => [...l.a, ...l.b].every(Number.isFinite)), texts, circles: circles.filter((c) => [c.x, c.y].every(Number.isFinite) && c.r > 0), arcs: arcs.filter((c) => [c.x, c.y, c.a0, c.a1].every(Number.isFinite) && c.r > 0), inserts, skjulte: skjult.size, afbrudt: antal > LOFT };
}

/** Enhed → mm. Ukendt: gæt ud fra størrelsen (et hus er 3–40 m). */
export function unitScale(units, lines) {
  if (UNIT_MM[units] && units) return UNIT_MM[units];
  let span = 0;
  for (const l of lines) span = Math.max(span, Math.abs(l.a[0] - l.b[0]), Math.abs(l.a[1] - l.b[1]));
  if (!span) return 1;
  if (span < 100) return 1000;          // meter
  if (span < 1000) return span < 200 ? 100 : 10;   // cm (eller dm)
  return 1;                              // mm
}

const ANG = Math.tan((2 * Math.PI) / 180);
/** Akseparallel streg → {o:"h"|"v", c: konstant koordinat, s, e} (s<e), ellers null. */
function axis(l, k) {
  const [x1, y1] = [l.a[0] * k, l.a[1] * k], [x2, y2] = [l.b[0] * k, l.b[1] * k], dx = Math.abs(x2 - x1), dy = Math.abs(y2 - y1);
  if (dx < 1 && dy < 1) return null;
  if (dy <= dx * ANG) return { o: "h", c: (y1 + y2) / 2, s: Math.min(x1, x2), e: Math.max(x1, x2), layer: l.layer };
  if (dx <= dy * ANG) return { o: "v", c: (x1 + x2) / 2, s: Math.min(y1, y2), e: Math.max(y1, y2), layer: l.layer };
  return null;
}

/** Saml stykker på samme linje: huller ≤ maxGap bliver til åbninger. → [{o,c,s,e,gaps:[[a,b]]}] */
export function mergeRuns(segs, { tol = 6, maxGap = 2600 } = {}) {
  const out = [];
  for (const o of ["h", "v"]) {
    const list = segs.filter((s) => s.o === o).sort((a, b) => a.c - b.c || a.s - b.s);
    const rows = [];
    for (const s of list) {
      const row = rows.find((r) => Math.abs(r.c - s.c) <= tol);
      if (row) row.items.push(s); else rows.push({ c: s.c, items: [s] });
    }
    for (const r of rows) {
      const items = r.items.sort((a, b) => a.s - b.s);
      let cur = null;
      for (const s of items) {
        if (cur && s.s <= cur.e + maxGap) {
          if (s.s > cur.e + 1) cur.gaps.push([cur.e, s.s]);
          cur.e = Math.max(cur.e, s.e);
        } else {
          if (cur) out.push(cur);
          cur = { o, c: r.c, s: s.s, e: s.e, gaps: [] };
        }
      }
      if (cur) out.push(cur);
    }
  }
  return out.filter((r) => r.e - r.s >= 200);
}

const overlap = (a, b) => Math.max(0, Math.min(a.e, b.e) - Math.max(a.s, b.s));

/** Par af parallelle linjer 60–600 mm fra hinanden → vægge med tykkelse; enlige linjer → væg langs linjen. */
export function pairWalls(runs) {
  const used = new Set(), walls = [];
  // Korte tværstreger (≤ 600 mm) er vægenderne – de lukker et vægpar og er ikke selv vægge
  const sorted = runs.filter((r) => r.e - r.s > 600).map((r, i) => ({ ...r, i })).sort((a, b) => (b.e - b.s) - (a.e - a.s));
  for (const r of sorted) {
    if (used.has(r.i)) continue;
    let best = null;
    for (const q of sorted) {
      if (q.i === r.i || used.has(q.i) || q.o !== r.o) continue;
      const d = Math.abs(q.c - r.c), ov = overlap(r, q);
      if (d < 60 || d > 600 || ov < 0.5 * Math.min(r.e - r.s, q.e - q.s)) continue;
      if (!best || d < best.d || (d === best.d && ov > best.ov)) best = { q, d, ov };
    }
    if (best) {
      used.add(r.i); used.add(best.q.i);
      const q = best.q, gaps = r.gaps.filter((g) => q.gaps.some((h) => overlap({ s: g[0], e: g[1] }, { s: h[0], e: h[1] }) > 0.5 * (g[1] - g[0])));
      walls.push({ o: r.o, c: (r.c + q.c) / 2, s: Math.min(r.s, q.s), e: Math.max(r.e, q.e), t: Math.round(best.d), gaps });
    }
  }
  for (const r of sorted) if (!used.has(r.i)) walls.push({ o: r.o, c: r.c, s: r.s, e: r.e, t: 0, gaps: r.gaps });
  return walls;
}

/** Vægge i andre vinkler: stregerne samles pr. retning, drejes til vandret, parres som de andre og drejes tilbage. Kun par af streger 60–600 mm fra hinanden – eller streger på et væglag. */
function skraaVaegge(pool, k, vaeglag) {
  const S = pool.filter((l) => !axis(l, k)).map((l) => ({ l, v: ((Math.atan2(l.b[1] - l.a[1], l.b[0] - l.a[0]) * 180) / Math.PI + 180) % 180, len: Math.hypot(l.b[0] - l.a[0], l.b[1] - l.a[1]) * k })).filter((q) => q.len > 300).sort((a, b) => b.len - a.len), G = [], ud = [];
  for (const q of S) { const g = G.find((z) => { const d = Math.abs(z.v - q.v); return Math.min(d, 180 - d) < 1; }); if (g) g.L.push(q.l); else if (G.length < 40) G.push({ v: q.v, L: [q.l] }); }
  for (const g of G) { const a = (g.v * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), ned = ([x, y]) => [x * c + y * s, -x * s + y * c], op = (x, y) => [x * c - y * s, x * s + y * c]; for (const w of pairWalls(mergeRuns(g.L.map((l) => axis({ layer: l.layer, a: ned(l.a), b: ned(l.b) }, k)).filter((q) => q?.o === "h")))) { if (!w.t && !vaeglag) continue; const p = op(w.s, w.c), q = op(w.e, w.c); ud.push({ p, q, t: w.t, gaps: w.gaps.map((z) => [z[0] - w.s, z[1] - w.s]), len: w.e - w.s }); } }
  return ud;
}
/** Skrå vægges ender føres til midterlinjen på den ydervæg, de møder – og omvendt – så hjørnerne lukker. */
function lukSkraa(W, altid = false) {
  const erS = (w) => Math.abs(w.x1 - w.x2) > 5 && Math.abs(w.y1 - w.y2) > 5; if (!altid && !W.some(erS)) return W;
  const L = W.map((w) => ({ p: [w.x1, w.y1], u: (() => { const l = Math.hypot(w.x2 - w.x1, w.y2 - w.y1) || 1; return [(w.x2 - w.x1) / l, (w.y2 - w.y1) / l]; })(), l: Math.hypot(w.x2 - w.x1, w.y2 - w.y1) }));
  return W.map((w, i) => { const n = { ...w }, a = L[i]; let foran = 0; for (const e of [1, 2]) { const d0 = e === 1 ? 0 : a.l; let best = null; W.forEach((q, j) => { if (j === i || (w.type !== "int" && q.type === "int")) return; const b = L[j], c = a.u[0] * b.u[1] - a.u[1] * b.u[0]; if (Math.abs(c) < 0.15) return; const r = [b.p[0] - a.p[0], b.p[1] - a.p[1]], t = (r[0] * b.u[1] - r[1] * b.u[0]) / c, s = (r[0] * a.u[1] - r[1] * a.u[0]) / c, tol = (Math.max(w.thickness, q.thickness) * 1.2) / Math.abs(c) + 60; if (Math.abs(t - d0) < tol && s > -tol && s < b.l + tol && (!best || Math.abs(t - d0) < Math.abs(best.t - d0))) best = { t }; }); if (best) { n["x" + e] = Math.round((a.p[0] + a.u[0] * best.t) * 10) / 10; n["y" + e] = Math.round((a.p[1] + a.u[1] * best.t) * 10) / 10; if (e === 1) foran = best.t; } } if (foran) n.openings = w.openings.map((o) => ({ ...o, pos: Math.round(o.pos - foran) })); return n; });
}

/** Hele vejen: DXF-tekst → Jarvis-model (mm, nederste venstre hjørne i 0,0). Kaster med en forståelig besked. */
export function dxfToModel(text, { wallHeight = 2600 } = {}) {
  const d = parseDXF(text);
  if (!d.lines.length) throw new Error("Fandt ingen streger i DXF-filen – er den tom, eller ligger alt på slukkede lag?");
  const k = unitScale(d.units, d.lines);
  // Små blokke (døre, møbler, sanitet) er ikke vægge. En stor blok er en indsat grundplan og læses som resten
  const BB = new Map(); for (const l of d.lines) if (l.ins) { const b = BB.get(l.ins) || [1e18, 1e18, -1e18, -1e18]; for (const p of [l.a, l.b]) { b[0] = Math.min(b[0], p[0]); b[1] = Math.min(b[1], p[1]); b[2] = Math.max(b[2], p[0]); b[3] = Math.max(b[3], p[1]); } BB.set(l.ins, b); }
  const lille = (l) => { const b = l.ins && BB.get(l.ins); return !!b && Math.max(b[2] - b[0], b[3] - b[1]) * k < 3500; }, dv = (l, R) => R.test(l.layer) || (l.blk && lille(l) && R.test(l.blk));
  const wallish = d.lines.filter((l) => WALL_LAYER.test(l.layer) && !lille(l));
  const pool = wallish.length >= 3 ? wallish : d.lines.filter((l) => !lille(l) && !SKIP_LAYER.test(l.layer) && !DOOR_LAYER.test(l.layer) && !WINDOW_LAYER.test(l.layer));
  const segs = pool.map((l) => axis(l, k)).filter(Boolean);
  if (segs.length + pool.filter((l) => !axis(l, k)).length < 3) throw new Error("Fandt ikke nok lige vægstreger i filen");
  const walls = pairWalls(mergeRuns(segs)), skraa = skraaVaegge(pool, k, wallish.length >= 3);
  const xs = [...walls.flatMap((w) => (w.o === "h" ? [w.s, w.e] : [w.c])), ...skraa.flatMap((w) => [w.p[0], w.q[0]])], ys = [...walls.flatMap((w) => (w.o === "v" ? [w.s, w.e] : [w.c])), ...skraa.flatMap((w) => [w.p[1], w.q[1]])];
  const x0 = Math.min(...xs), y0 = Math.min(...ys), x1 = Math.max(...xs), y1 = Math.max(...ys);
  const onEdge = (w) => (w.o === "h" ? Math.min(Math.abs(w.c - y0), Math.abs(w.c - y1)) : Math.min(Math.abs(w.c - x0), Math.abs(w.c - x1))) < 400;
  // Dør/vindue: et hul tæt på en streg i dør- eller vindueslaget; ellers vindue i ydervæg, dør i indervæg
  const marks = d.lines.map((l) => ({ kind: dv(l, DOOR_LAYER) ? "door" : dv(l, WINDOW_LAYER) ? "window" : "", x: (l.a[0] + l.b[0]) / 2 * k, y: (l.a[1] + l.b[1]) / 2 * k })).filter((m) => m.kind);
  const kindAt = (w, g, ext) => {
    const mid = (g[0] + g[1]) / 2, [px, py] = w.o === "h" ? [mid, w.c] : [w.c, mid], r = Math.max(600, g[1] - g[0]);
    const hit = marks.filter((m) => Math.hypot(m.x - px, m.y - py) <= r).sort((a, b) => Math.hypot(a.x - px, a.y - py) - Math.hypot(b.x - px, b.y - py))[0];
    return hit?.kind || (ext ? "window" : "door");
  };
  const ret0 = walls.map((w) => {
    const ext = w.t >= 200 || (onEdge(w) && w.t !== 0 ? w.t >= 150 : onEdge(w));
    const t = w.t || (ext ? 300 : 108);
    const [ax, ay, bx, by] = w.o === "h" ? [w.s, w.c, w.e, w.c] : [w.c, w.s, w.c, w.e];
    const openings = w.gaps.filter((g) => g[1] - g[0] >= 500 && g[1] - g[0] <= 2600).map((g) => {
      const type = kindAt(w, g, ext);
      return { pos: Math.round((g[0] + g[1]) / 2 - w.s), width: Math.round(g[1] - g[0]), height: type === "door" ? 2100 : 1300, sill: type === "door" ? 0 : 900, type };
    });
    return { x1: Math.round(ax - x0), y1: Math.round(ay - y0), x2: Math.round(bx - x0), y2: Math.round(by - y0), thickness: t, type: ext ? "ext" : "int", openings };
  });
  // De skrå: ydervæg efter tykkelsen (som de øvrige ydervægge) eller når der er frit på den ene side
  const yt = ret0.filter((w) => w.type === "ext").map((w) => w.thickness).sort((a, b) => a - b), graense = yt.length ? yt[yt.length >> 1] * 0.75 : 200, skr = skraa.map((w) => { const u = [(w.q[0] - w.p[0]) / w.len, (w.q[1] - w.p[1]) / w.len], t = w.t || (yt[0] || 300), ext = t >= Math.min(200, graense), punkt = (d) => [w.p[0] + u[0] * d, w.p[1] + u[1] * d], openings = w.gaps.filter((g) => g[1] - g[0] >= 500 && g[1] - g[0] <= 2600).map((g) => { const m0 = punkt((g[0] + g[1]) / 2), hit = marks.filter((q) => Math.hypot(q.x - m0[0], q.y - m0[1]) <= Math.max(600, g[1] - g[0])).sort((a, b) => Math.hypot(a.x - m0[0], a.y - m0[1]) - Math.hypot(b.x - m0[0], b.y - m0[1]))[0], type = hit?.kind || (ext ? "window" : "door"); return { pos: Math.round((g[0] + g[1]) / 2), width: Math.round(g[1] - g[0]), height: type === "door" ? 2100 : 1300, sill: type === "door" ? 0 : 900, type }; }); return { x1: w.p[0] - x0, y1: w.p[1] - y0, x2: w.q[0] - x0, y2: w.q[1] - y0, thickness: t, type: ext ? "ext" : "int", openings }; });
  // To buer med samme centrum 60–600 mm fra hinanden på et væglag (eller i en fil uden væglag) er en buet væg
  const buer = [], brugteBuer = new Set(), A = d.arcs.filter((q) => !q.ins && (WALL_LAYER.test(q.layer) || (wallish.length < 3 && !SKIP_LAYER.test(q.layer) && !DOOR_LAYER.test(q.layer) && !WINDOW_LAYER.test(q.layer))));
  A.forEach((p, i) => { if (brugteBuer.has(p)) return; const sw = (q) => (((q.a1 - q.a0) % 360) + 360) % 360, j = A.findIndex((q, z) => z > i && !brugteBuer.has(q) && Math.hypot(q.x - p.x, q.y - p.y) * k < 30 && Math.abs(q.r - p.r) * k >= 60 && Math.abs(q.r - p.r) * k <= 600 && Math.abs(sw(q) - sw(p)) < 15); if (j < 0) return; const q = A[j], R = ((p.r + q.r) / 2) * k, v0 = (((p.a0 + q.a0) / 2 + (Math.abs(p.a0 - q.a0) > 180 ? 180 : 0)) * Math.PI) / 180, v = (((sw(p) + sw(q)) / 2) * Math.PI) / 180, pk = (a) => [p.x * k + R * Math.cos(a) - x0, p.y * k + R * Math.sin(a) - y0], t = Math.round(Math.abs(q.r - p.r) * k); if (v * R < 500) return; brugteBuer.add(p); brugteBuer.add(q); try { buer.push(...bueVaegge({ type: t >= Math.min(200, graense) ? "ext" : "int", thickness: t }, pk(v0), pk(v0 + v), pilGennem(pk(v0), pk(v0 + v), pk(v0 + v / 2))).walls); } catch { /* for lille en bue */ } });
  const out = [...lukSkraa([...ret0, ...skr].map((w) => { if (!buer.length) return w; const n = { ...w }; for (const e of [1, 2]) for (const b of [[buer[0].x1, buer[0].y1], ...buer.map((z) => [z.x2, z.y2])]) if (Math.hypot(n["x" + e] - b[0], n["y" + e] - b[1]) < w.thickness * 0.8 + 30) { if (e === 1) { const l = Math.hypot(w.x2 - w.x1, w.y2 - w.y1) || 1, fl = ((b[0] - w.x1) * (w.x2 - w.x1) + (b[1] - w.y1) * (w.y2 - w.y1)) / l; n.openings = (w.openings || []).map((o) => ({ ...o, pos: Math.round(o.pos - fl) })); } n["x" + e] = b[0]; n["y" + e] = b[1]; } return n; }), buer.length > 0), ...buer];
  const somNavn = (t) => !t.blk && t.text.length <= 40, labels = d.texts.filter(somNavn).filter((t) => !SKIP_LAYER.test(t.layer) || /text|tekst/i.test(t.layer))
    .filter((t) => !/^[\d\s.,x×+\-/m²]+$/i.test(t.text))
    .map((t) => ({ x: Math.round(t.x * k - x0), y: Math.round(t.y * k - y0), text: t.text }))
    .filter((t) => t.x >= -200 && t.y >= -200 && t.x <= x1 - x0 + 200 && t.y <= y1 - y0 + 200);
  const m = { units: "mm", wallHeight, walls: out, roof: { type: "gable", pitch: 35, overhang: 500 }, slab: true, labels, source: "dxf" };
  // Resten af tegningen (inventar, installationer, skrå streger, cirkler og buer) kommer med som frie streger på lag med DXF-lagenes navne
  const brugt = new Set(pool), T = (x, y) => [Math.round(x * k - x0), Math.round(y * k - y0)], ok = (L) => !IKKE_LAG.test(L) && !DOOR_LAYER.test(L) && !WINDOW_LAYER.test(L) && !WALL_LAYER.test(L);
  const inde = ([x, y]) => x > -20000 && y > -20000 && x < x1 - x0 + 20000 && y < y1 - y0 + 20000, det = [], MAKS = 4000, blkOk = (q) => !(q.blk && lille(q) && (DOOR_LAYER.test(q.blk) || WINDOW_LAYER.test(q.blk))); let udeladt = 0, sidste = null;
  const ny = (e) => { if (det.length >= MAKS) { udeladt++; return null; } const q = { id: "x" + det.length.toString(36) + Math.random().toString(36).slice(2, 6), ...e }; det.push(q); return q; };
  const paaSkraa = (l) => skraa.some((w) => { const u = [(w.q[0] - w.p[0]) / w.len, (w.q[1] - w.p[1]) / w.len]; return [l.a, l.b].every((p) => { const x = p[0] * k - w.p[0], y = p[1] * k - w.p[1], s = x * u[0] + y * u[1]; return Math.abs(-x * u[1] + y * u[0]) <= (w.t || 40) / 2 + 12 && s > -20 && s < w.len + 20; }); });   // vægstreger bliver ikke også til løse streger
  for (const l of d.lines) { if (skraa.length && brugt.has(l) && paaSkraa(l)) { sidste = null; continue; } if (!blkOk(l) || !(ok(l.layer) || (brugt.has(l) && !axis(l, k) && !WALL_LAYER.test(l.layer))) || (brugt.has(l) && axis(l, k))) { sidste = null; continue; } const a = T(...l.a), b = T(...l.b); if (!inde(a) || !inde(b) || Math.hypot(a[0] - b[0], a[1] - b[1]) < 5) { sidste = null; continue; }
    const s = sidste && sidste.e.pts[sidste.e.pts.length - 1]; if (sidste && l.p && sidste.p === l.p && Math.hypot(s[0] - a[0], s[1] - a[1]) < 2 && sidste.e.pts.length < 400) sidste.e.pts.push(b); else { const e = ny({ k: "linje", pts: [a, b], lag: lagNavn(l.layer) }); sidste = e ? { e, p: l.p } : null; } }
  for (const c of d.circles) if (ok(c.layer) && blkOk(c) && inde(T(c.x, c.y))) ny({ k: "cirkel", pts: [T(c.x, c.y)], r: Math.round(c.r * k), lag: lagNavn(c.layer) });
  for (const c of d.arcs) { if (brugteBuer.has(c) || !ok(c.layer) || !blkOk(c) || !inde(T(c.x, c.y))) continue; const sw = (((c.a1 - c.a0) % 360) + 360) % 360 || 360, P = [0, 0.5, 1].map((f) => { const v = ((c.a0 + sw * f) * Math.PI) / 180; return T(c.x + c.r * Math.cos(v), c.y + c.r * Math.sin(v)); }); ny({ k: "bue", pts: P, lag: lagNavn(c.layer) }); }
  // Tekst, der ikke er et rumnavn (beskrivelser, møbelnavne i blokke), bliver til noter. Rene tal er næsten altid mål
  let tekster = 0; for (const t of d.texts) { if (somNavn(t) || !ok(t.layer) && !/text|tekst|note/i.test(t.layer) || /^[\d\s.,x×+\-/m²±Ø°]+$/i.test(t.text) || !blkOk(t) || !inde(T(t.x, t.y)) || tekster >= 300) continue; if (ny({ k: "note", pts: [T(t.x, t.y)], tekst: t.text.slice(0, 200), lag: lagNavn(t.layer === "0" ? "Tekst" : t.layer) })) tekster++; }
  if (det.length) { m.detalje = det; m.lag = [{ navn: "Detaljer", farve: "auto", vis: true, laas: false }, ...[...new Set(det.map((e) => e.lag))].filter((n) => n !== "Detaljer").map((navn) => ({ navn, farve: "auto", vis: true, laas: false }))]; }
  return { model: m, check: validateModel(m), stats: { blokke: d.inserts.length, tekster, skjulte: d.skjulte, afbrudt: d.afbrudt, detaljer: det.length, udeladt, lag: (m.lag || []).length ? m.lag.length - 1 : 0, walls: out.length, ext: out.filter((w) => w.type === "ext").length, openings: out.reduce((n, w) => n + w.openings.length, 0), scale: k } };
}
