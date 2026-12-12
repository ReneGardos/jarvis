// DXF fra andre CAD-programmer (AutoCAD, BricsCAD, LibreCAD, ArchiCAD-eksport …) → redigerbar Jarvis-model.
// Rene funktioner (testes i node): læs LINE/LWPOLYLINE/POLYLINE/TEXT, find vægge som par af parallelle streger,
// huller i væglinjerne bliver til døre og vinduer. Kun akseparallelle vægge (som resten af Jarvis' CAD).
import { validateModel } from "./cad.js";

const UNIT_MM = { 0: 1, 1: 25.4, 2: 304.8, 4: 1, 5: 10, 6: 1000 };       // $INSUNITS → mm (0 = ukendt → gæt)
const WALL_LAYER = /(^|[^a-z])(wall|walls|væg|vaeg|vægge|vaegge|mur|a-wall|ydervæg|indervæg)/i;
const SKIP_LAYER = /dim|mål|maal|text|tekst|hatch|skravur|møbel|mobel|furn|inventar|akse|axis|grid/i;
const DOOR_LAYER = /door|dør|doer|dor\b/i, WINDOW_LAYER = /window|vindue|win\b/i;

/** DXF-tekst → {units, lines:[{layer,a:[x,y],b:[x,y]}], texts:[{layer,x,y,text}]}. Tåler CRLF og R12/R2000+. */
export function parseDXF(text) {
  const rows = String(text || "").split(/\r?\n/);
  const pairs = [];
  for (let i = 0; i + 1 < rows.length; i += 2) pairs.push([parseInt(rows[i].trim(), 10), rows[i + 1].replace(/\s+$/, "")]);
  let units = 0, section = "";
  const lines = [], texts = [];
  let ent = null, poly = null;
  const flush = () => {
    if (!ent) return;
    const g = (c) => ent.v[c]?.[0], n = (c) => parseFloat(g(c));
    if (ent.t === "LINE") lines.push({ layer: g(8) || "0", a: [n(10), n(20)], b: [n(11), n(21)] });
    else if (ent.t === "LWPOLYLINE") {
      const xs = ent.v[10] || [], ys = ent.v[20] || [], pts = xs.map((x, i) => [parseFloat(x), parseFloat(ys[i])]);
      const closed = (parseInt(g(70) || "0", 10) & 1) === 1;
      for (let i = 0; i + 1 < pts.length; i++) lines.push({ layer: g(8) || "0", a: pts[i], b: pts[i + 1] });
      if (closed && pts.length > 2) lines.push({ layer: g(8) || "0", a: pts[pts.length - 1], b: pts[0] });
    } else if (ent.t === "POLYLINE") poly = { layer: g(8) || "0", closed: (parseInt(g(70) || "0", 10) & 1) === 1, pts: [] };
    else if (ent.t === "VERTEX" && poly) poly.pts.push([n(10), n(20)]);
    else if (ent.t === "SEQEND" && poly) {
      const p = poly.pts;
      for (let i = 0; i + 1 < p.length; i++) lines.push({ layer: poly.layer, a: p[i], b: p[i + 1] });
      if (poly.closed && p.length > 2) lines.push({ layer: poly.layer, a: p[p.length - 1], b: p[0] });
      poly = null;
    } else if (ent.t === "TEXT" || ent.t === "MTEXT") {
      const raw = (ent.v[3] || []).join("") + (g(1) || "");
      const t = raw.replace(/\\U\+([0-9a-f]{4})/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/\\P/g, " ")
        .replace(/\\[A-Za-z][^;]*;/g, "").replace(/[{}]/g, "").trim();
      if (t) texts.push({ layer: g(8) || "0", x: n(10), y: n(20), text: t });
    }
    ent = null;
  };
  for (let i = 0; i < pairs.length; i++) {
    const [c, v] = pairs[i];
    if (c === 0) {
      flush();
      if (v === "SECTION") { section = pairs[i + 1]?.[1] || ""; continue; }
      if (v === "ENDSEC") { section = ""; continue; }
      if (section === "ENTITIES" || section === "BLOCKS") ent = section === "ENTITIES" ? { t: v, v: {} } : null;
      continue;
    }
    if (section === "HEADER" && c === 9 && v === "$INSUNITS") { units = parseInt(pairs[i + 1]?.[1] || "0", 10) || 0; continue; }
    if (ent) (ent.v[c] ||= []).push(v);
  }
  flush();
  return { units, lines: lines.filter((l) => [...l.a, ...l.b].every(Number.isFinite)), texts };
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

/** Hele vejen: DXF-tekst → Jarvis-model (mm, nederste venstre hjørne i 0,0). Kaster med en forståelig besked. */
export function dxfToModel(text, { wallHeight = 2600 } = {}) {
  const d = parseDXF(text);
  if (!d.lines.length) throw new Error("Fandt ingen streger i DXF-filen – er den tom, eller er tegningen lagt i blokke?");
  const k = unitScale(d.units, d.lines);
  const wallish = d.lines.filter((l) => WALL_LAYER.test(l.layer));
  const pool = wallish.length >= 3 ? wallish : d.lines.filter((l) => !SKIP_LAYER.test(l.layer) && !DOOR_LAYER.test(l.layer) && !WINDOW_LAYER.test(l.layer));
  const segs = pool.map((l) => axis(l, k)).filter(Boolean);
  if (segs.length < 3) throw new Error("Fandt ikke nok lige, vandrette/lodrette vægstreger – Jarvis kan kun læse retvinklede planer");
  const walls = pairWalls(mergeRuns(segs));
  const xs = walls.flatMap((w) => (w.o === "h" ? [w.s, w.e] : [w.c])), ys = walls.flatMap((w) => (w.o === "v" ? [w.s, w.e] : [w.c]));
  const x0 = Math.min(...xs), y0 = Math.min(...ys), x1 = Math.max(...xs), y1 = Math.max(...ys);
  const onEdge = (w) => (w.o === "h" ? Math.min(Math.abs(w.c - y0), Math.abs(w.c - y1)) : Math.min(Math.abs(w.c - x0), Math.abs(w.c - x1))) < 400;
  // Dør/vindue: et hul tæt på en streg i dør- eller vindueslaget; ellers vindue i ydervæg, dør i indervæg
  const marks = d.lines.map((l) => ({ kind: DOOR_LAYER.test(l.layer) ? "door" : WINDOW_LAYER.test(l.layer) ? "window" : "", x: (l.a[0] + l.b[0]) / 2 * k, y: (l.a[1] + l.b[1]) / 2 * k })).filter((m) => m.kind);
  const kindAt = (w, g, ext) => {
    const mid = (g[0] + g[1]) / 2, [px, py] = w.o === "h" ? [mid, w.c] : [w.c, mid], r = Math.max(600, g[1] - g[0]);
    const hit = marks.filter((m) => Math.hypot(m.x - px, m.y - py) <= r).sort((a, b) => Math.hypot(a.x - px, a.y - py) - Math.hypot(b.x - px, b.y - py))[0];
    return hit?.kind || (ext ? "window" : "door");
  };
  const out = walls.map((w) => {
    const ext = w.t >= 200 || (onEdge(w) && w.t !== 0 ? w.t >= 150 : onEdge(w));
    const t = w.t || (ext ? 300 : 108);
    const [ax, ay, bx, by] = w.o === "h" ? [w.s, w.c, w.e, w.c] : [w.c, w.s, w.c, w.e];
    const openings = w.gaps.filter((g) => g[1] - g[0] >= 500 && g[1] - g[0] <= 2600).map((g) => {
      const type = kindAt(w, g, ext);
      return { pos: Math.round((g[0] + g[1]) / 2 - w.s), width: Math.round(g[1] - g[0]), height: type === "door" ? 2100 : 1300, sill: type === "door" ? 0 : 900, type };
    });
    return { x1: Math.round(ax - x0), y1: Math.round(ay - y0), x2: Math.round(bx - x0), y2: Math.round(by - y0), thickness: t, type: ext ? "ext" : "int", openings };
  });
  const labels = d.texts.filter((t) => !SKIP_LAYER.test(t.layer) || /text|tekst/i.test(t.layer))
    .filter((t) => !/^[\d\s.,x×+\-/m²]+$/i.test(t.text) && t.text.length <= 40)
    .map((t) => ({ x: Math.round(t.x * k - x0), y: Math.round(t.y * k - y0), text: t.text }))
    .filter((t) => t.x >= -200 && t.y >= -200 && t.x <= x1 - x0 + 200 && t.y <= y1 - y0 + 200);
  const m = { units: "mm", wallHeight, walls: out, roof: { type: "gable", pitch: 35, overhang: 500 }, slab: true, labels, source: "dxf" };
  return { model: m, check: validateModel(m), stats: { walls: out.length, ext: out.filter((w) => w.type === "ext").length, openings: out.reduce((n, w) => n + w.openings.length, 0), scale: k } };
}
