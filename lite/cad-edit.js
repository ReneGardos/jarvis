// Redigering af CAD-modellen: snap, vægge, åbninger, rumtekster, mål og fortryd/gentag.
// Rene funktioner der returnerer en NY model (den gamle ændres aldrig) – så fortryd er trivielt og alt kan testes.
import { mesh3d, r3, wallGeom } from "./cad.js";

const clone = (m) => JSON.parse(JSON.stringify(m));
const DEFAULT_T = { ext: 300, int: 108 };
export const MIN_WALL = 100;

/** Snap (som AutoCAD OSNAP): vægende, så midtpunkt, så nærmeste punkt på en væg, ellers gitter. Returnerer {x, y, kind}. */
export function snap([x, y], m, { grid = 100, tol = 250, mid = true, near = false } = {}) {
  let best = null, bd = tol;
  for (const w of m?.walls || []) {
    for (const [px, py] of [[w.x1, w.y1], [w.x2, w.y2]]) {
      const d = Math.hypot(px - x, py - y);
      if (d <= bd) { bd = d; best = { x: px, y: py, kind: "endpoint" }; }
    }
  }
  if (best) return best;
  if (mid) for (const w of m?.walls || []) {
    const px = (w.x1 + w.x2) / 2, py = (w.y1 + w.y2) / 2, d = Math.hypot(px - x, py - y);
    if (d <= bd * 0.8) { bd = d; best = { x: px, y: py, kind: "midpoint" }; }
  }
  if (best) return best;
  if (near) { const h = nearestWall(m, [x, y], tol * 0.6); if (h) { const w = m.walls[h.index], g = wallGeom(w); return { x: r3(w.x1 + g.ux * Math.round(h.pos / 10) * 10), y: r3(w.y1 + g.uy * Math.round(h.pos / 10) * 10), kind: "nearest" }; } }
  if (!grid) return { x, y, kind: "free" };
  return { x: Math.round(x / grid) * grid, y: Math.round(y / grid) * grid, kind: "grid" };
}

/** Lås til hver 15°, når der peges inden for 4° af den. Længden rundes til 10 mm. */
export function polar([x0, y0], [x1, y1], { trin = 15, tol = 4 } = {}) {
  const l = Math.hypot(x1 - x0, y1 - y0); if (l < 1) return [x1, y1]; const v = (Math.atan2(y1 - y0, x1 - x0) * 180) / Math.PI, n = Math.round(v / trin) * trin; if (Math.abs(v - n) > tol) return [x1, y1];
  const a = (n * Math.PI) / 180, L = Math.round((l * Math.cos(((v - n) * Math.PI) / 180)) / 10) * 10; return [r3(x0 + Math.cos(a) * L), r3(y0 + Math.sin(a) * L)];
}
/** Lås til vandret/lodret ud fra den største komponent. */
export function ortho([x0, y0], [x1, y1]) {
  return Math.abs(x1 - x0) >= Math.abs(y1 - y0) ? [x1, y0] : [x0, y1];
}

export function addWall(m, p0, p1, type = "ext", thickness, fri = false) {   // fri: skrå vægge er tilladt
  const [x1, y1] = p0, [x2, y2] = fri ? p1 : ortho(p0, p1);
  if (Math.hypot(x2 - x1, y2 - y1) < MIN_WALL) throw new Error(`En væg skal være mindst ${MIN_WALL} mm`);
  const n = clone(m);
  n.walls = n.walls || [];
  n.walls.push({ x1: r3(x1), y1: r3(y1), x2: r3(x2), y2: r3(y2), thickness: thickness || DEFAULT_T[type] || 300, type, openings: [] });
  return n;
}

export function deleteWall(m, i) {
  if (!m.walls?.[i]) throw new Error("Væggen findes ikke");
  const n = clone(m);
  n.walls.splice(i, 1);
  return n;
}

/** Ændr en væg. Åbninger, der ikke længere kan være i væggen, flyttes ind eller fjernes – aldrig stille fejl. */
export function updateWall(m, i, patch) {
  if (!m.walls?.[i]) throw new Error("Væggen findes ikke");
  const n = clone(m);
  const w = Object.assign(n.walls[i], patch);
  if (w.vt && patch.vt === undefined && (patch.type || (patch.thickness && patch.thickness !== m.walls[i].thickness))) { delete w.vt; delete w.vende; }   // ny tykkelse eller del: typen passer ikke længere (vaegtype-ret.js finder selv en, hvor det kan lade sig gøre)
  if (patch.type && !patch.thickness) w.thickness = DEFAULT_T[patch.type] || w.thickness;
  const g = wallGeom(w);
  if (g.len < MIN_WALL) throw new Error(`En væg skal være mindst ${MIN_WALL} mm`);
  const removed = [];
  w.openings = (w.openings || []).filter((o) => {
    if (o.width > g.len) { removed.push(o); return false; }
    o.pos = Math.min(Math.max(o.pos, o.width / 2), g.len - o.width / 2);
    return true;
  });
  n._removed = removed.length;
  return n;
}

/** Nærmeste væg til et punkt: indeks, afstand langs væggen (pos) og vinkelret afstand. */
export function nearestWall(m, [x, y], maxDist = 600) {
  let best = null;
  (m.walls || []).forEach((w, i) => {
    let g; try { g = wallGeom(w); } catch { return; }
    const t = Math.max(0, Math.min(g.len, (x - w.x1) * g.ux + (y - w.y1) * g.uy));
    const px = w.x1 + g.ux * t, py = w.y1 + g.uy * t;
    const d = Math.hypot(x - px, y - py);
    if (d <= maxDist && (!best || d < best.dist)) best = { index: i, pos: t, dist: d, len: g.len };
  });
  return best;
}

export const OPENING_DEFAULTS = {
  window: { width: 1200, height: 1200, sill: 900 },
  door: { width: 1000, height: 2100, sill: 0 },
};

/** Indsæt dør/vindue; klemmes ind i væggen og må ikke overlappe andre åbninger. */
export function addOpening(m, i, pos, type = "window", size = {}) {
  const w0 = m.walls?.[i];
  if (!w0) throw new Error("Væggen findes ikke");
  const len = wallGeom(w0).len;
  const o = { type, ...OPENING_DEFAULTS[type], ...size };
  if (o.width + 200 > len) throw new Error("Væggen er for kort til åbningen");
  o.pos = r3(Math.min(Math.max(pos, o.width / 2 + 100), len - o.width / 2 - 100));
  for (const e of w0.openings || []) {
    if (Math.abs(e.pos - o.pos) < (e.width + o.width) / 2 + 50) throw new Error("Åbningen overlapper en anden åbning");
  }
  if ((o.sill || 0) + o.height > (m.wallHeight || 2600)) throw new Error("Åbningen er højere end væggen");
  const n = clone(m);
  (n.walls[i].openings ||= []).push(o);
  n.walls[i].openings.sort((a, b) => a.pos - b.pos);
  return n;
}

export function removeOpening(m, i, j) {
  if (!m.walls?.[i]?.openings?.[j]) throw new Error("Åbningen findes ikke");
  const n = clone(m);
  n.walls[i].openings.splice(j, 1);
  return n;
}

export function addLabel(m, [x, y], text) {
  const t = String(text || "").trim().slice(0, 60);
  if (!t) throw new Error("Teksten er tom");
  const n = clone(m);
  (n.labels ||= []).push({ x: r3(x), y: r3(y), text: t });
  return n;
}
export function removeLabel(m, k) {
  if (!m.labels?.[k]) throw new Error("Teksten findes ikke");
  const n = clone(m);
  n.labels.splice(k, 1);
  return n;
}

// ---------------- Flyt og stræk (greb) ----------------
const same = (ax, ay, bx, by) => Math.abs(ax - bx) < 1 && Math.abs(ay - by) < 1;

/**
 * Flyt væg i med (dx, dy). Vægge der er forbundet til den, strækkes med (deres fælles endepunkt flyttes),
 * så planen hænger sammen – som STRETCH i AutoCAD. Åbninger bevarer deres plads målt fra vægstart.
 */
export function moveWall(m, i, dx, dy) {
  const w0 = m.walls?.[i]; if (!w0) throw new Error("Væggen findes ikke");
  if (!dx && !dy) return m;
  const n = clone(m), w = n.walls[i];
  const ends = [[w0.x1, w0.y1], [w0.x2, w0.y2]];
  n.walls.forEach((v, k) => {
    if (k === i) return;
    for (const [ex, ey] of ends) {
      if (same(v.x1, v.y1, ex, ey)) { v.x1 = r3(v.x1 + dx); v.y1 = r3(v.y1 + dy); }
      if (same(v.x2, v.y2, ex, ey)) { v.x2 = r3(v.x2 + dx); v.y2 = r3(v.y2 + dy); }
    }
  });
  w.x1 = r3(w.x1 + dx); w.y1 = r3(w.y1 + dy); w.x2 = r3(w.x2 + dx); w.y2 = r3(w.y2 + dy);
  return fixOpenings(n);
}

/** Flyt et endepunkt (end = 1 eller 2). Med ortho flyttes forbundne vinkelrette vægge parallelt, så alt forbliver retvinklet. */
export function moveEndpoint(m, i, end, [nx, ny], { orthoLock = true } = {}) {
  const w0 = m.walls?.[i]; if (!w0) throw new Error("Væggen findes ikke");
  const ox = end === 1 ? w0.x1 : w0.x2, oy = end === 1 ? w0.y1 : w0.y2;
  let dx = nx - ox, dy = ny - oy;
  if (orthoLock) { const g = wallGeom(w0); const d = dx * g.ux + dy * g.uy; dx = g.ux * d; dy = g.uy * d; } // kun langs væggen
  if (Math.hypot(dx, dy) < 0.5) return m;
  const linked = m.walls.map((v, k) => k).filter((k) => k !== i && (same(m.walls[k].x1, m.walls[k].y1, ox, oy) || same(m.walls[k].x2, m.walls[k].y2, ox, oy)));
  const isAlong = (k) => { const g = wallGeom(m.walls[k]); return Math.abs(dx * g.ux + dy * g.uy) > Math.hypot(dx, dy) * 0.99; };
  const perp = orthoLock ? linked.filter((k) => !isAlong(k)) : [];
  let n;
  if (perp.length) {
    // Retvinklet stræk: den første vinkelrette væg flyttes parallelt (og trækker alt forbundet med), de øvrige forlænges
    n = moveWall(m, perp[0], dx, dy);
    for (const k of perp.slice(1)) {
      const v = n.walls[k], far1 = !same(m.walls[k].x1, m.walls[k].y1, ox, oy);
      if (far1) { v.x1 = r3(v.x1 + dx); v.y1 = r3(v.y1 + dy); } else { v.x2 = r3(v.x2 + dx); v.y2 = r3(v.y2 + dy); }
    }
  } else {
    n = clone(m);
    for (const k of linked) { const v = n.walls[k]; if (same(v.x1, v.y1, ox, oy)) { v.x1 = r3(v.x1 + dx); v.y1 = r3(v.y1 + dy); } if (same(v.x2, v.y2, ox, oy)) { v.x2 = r3(v.x2 + dx); v.y2 = r3(v.y2 + dy); } }
    const w = n.walls[i];
    if (end === 1) { w.x1 = r3(w.x1 + dx); w.y1 = r3(w.y1 + dy); } else { w.x2 = r3(w.x2 + dx); w.y2 = r3(w.y2 + dy); }
  }
  for (const w of n.walls) if (Math.hypot(w.x2 - w.x1, w.y2 - w.y1) < MIN_WALL) throw new Error(`En væg skal være mindst ${MIN_WALL} mm`);
  return fixOpenings(n);
}

/** Hold åbninger inde i væggene efter en flytning; fjern dem der ikke kan være der. */
function fixOpenings(n) {
  let removed = 0;
  for (const w of n.walls) {
    let len; try { len = wallGeom(w).len; } catch { continue; }
    w.openings = (w.openings || []).filter((o) => { if (o.width + 100 > len) { removed++; return false; } o.pos = r3(Math.min(Math.max(o.pos, o.width / 2 + 50), len - o.width / 2 - 50)); return true; });
  }
  n._removed = removed;
  return n;
}

/** Skub en åbning langs sin væg. */
export function moveOpening(m, i, j, pos) {
  const w0 = m.walls?.[i], o0 = w0?.openings?.[j]; if (!o0) throw new Error("Åbningen findes ikke");
  const len = wallGeom(w0).len, p = Math.min(Math.max(pos, o0.width / 2 + 50), len - o0.width / 2 - 50);
  for (const [k, e] of (w0.openings || []).entries()) if (k !== j && Math.abs(e.pos - p) < (e.width + o0.width) / 2 + 50) throw new Error("Åbningen ville overlappe en anden");
  const n = clone(m); n.walls[i].openings[j].pos = r3(p); n.walls[i].openings.sort((a, b) => a.pos - b.pos);
  return n;
}

export function moveLabel(m, k, [x, y]) {
  if (!m.labels?.[k]) throw new Error("Teksten findes ikke");
  const n = clone(m); n.labels[k].x = r3(x); n.labels[k].y = r3(y); return n;
}

/** Rektangel af fire vægge (fx et skur eller et rum). Hjørnerne deles, så strækning virker. */
export function addRect(m, [x0, y0], [x1, y1], type = "ext", thickness) {
  if (Math.abs(x1 - x0) < MIN_WALL || Math.abs(y1 - y0) < MIN_WALL) throw new Error("Rektanglet er for lille");
  let n = m;
  const pts = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  for (let k = 0; k < 4; k++) n = addWall(n, pts[k], pts[(k + 1) % 4], type, thickness);
  return n;
}

/** Kopiér en væg med forskydning (dx, dy). */
export function copyWall(m, i, dx, dy) {
  const w = m.walls?.[i]; if (!w) throw new Error("Væggen findes ikke");
  const n = clone(m);
  n.walls.push({ ...clone(w), x1: r3(w.x1 + dx), y1: r3(w.y1 + dy), x2: r3(w.x2 + dx), y2: r3(w.y2 + dy) });
  return n;
}

/**
 * Kommandolinje som i AutoCAD. Tolker en indtastning ud fra situationen.
 * Returnerer { kind: "tool"|"point"|"length"|"close"|"undo"|"redo"|"fit"|"cancel"|"move"|"set"|"error", ... }.
 *   "V"/"VÆG" → ydervæg · "I" → indervæg · "R" → rektangel · "VI" → vindue · "D" → dør · "T" → tekst · "M" → mål · "S"/"SLET" → slet
 *   "4500" → længde i musens retning · "@3000,0" → relativt punkt · "@4000<90" → længde og vinkel · "1200,3400" → absolut punkt
 *   "C"/"LUK" → luk polylinjen · "F 500" → flyt valgt væg 500 mm vinkelret · "L 4200" → sæt længde på valgt væg
 */
export function parseCommand(input, { start = null, dir = [1, 0] } = {}) {
  const t = String(input || "").trim().toLowerCase().replace(",", ",");
  if (!t) return { kind: "none" };
  const TOOLS = { v: "ext", "væg": "ext", w: "ext", wall: "ext", l: "ext", i: "int", iv: "int", "indervæg": "int", r: "rect", rek: "rect", rec: "rect", "rektangel": "rect",
    vi: "window", vindue: "window", win: "window", d: "door", "dør": "door", door: "door", t: "label", tekst: "label", m: "measure", "mål": "measure", di: "measure",
    s: "erase", slet: "erase", e: "erase", erase: "erase", "vælg": "select", sel: "select", flyt: "select", p: "pan", pan: "pan" };
  Object.assign(TOOLS, { li: "linje", linje: "linje", line: "linje", pl: "linje", fr: "frekt", firkant: "frekt", ci: "cirkel", cirkel: "cirkel", circle: "cirkel", no: "note", note: "note", le: "note", sk: "skrav", hatch: "skrav", ha: "skrav", skravering: "skrav", sr: "fyld", ko: "komp", komponent: "komp", ma: "multi", fo: "forl", pe: "pen", pen: "pen", "frihånd": "pen", bu: "bue", bue: "bue", arc: "bue", a: "bue", sky: "sky", rc: "sky", revcloud: "sky", vm: "vinkel", vinkel: "vinkel", dan: "vinkel" });
  if (t in TOOLS && TOOLS[t]) return { kind: "tool", tool: TOOLS[t] };
  if (["u", "undo", "fortryd"].includes(t)) return { kind: "undo" };
  if (["redo", "gentag"].includes(t)) return { kind: "redo" };
  if (["z", "zoom", "fit", "tilpas", "ze"].includes(t)) return { kind: "fit" };
  if (["esc", "stop", "annuller"].includes(t)) return { kind: "cancel" };
  if (["c", "luk", "close"].includes(t)) return { kind: "close" };
  let mm, t2 = null;
  if ((mm = t.match(/^(?:f|flyt|move)\s+(-?\d+(?:[.,]\d+)?)$/))) return { kind: "move", d: num(mm[1]) };
  // BricsCAD-ændringskommandoer på den valgte væg
  if ((mm = t.match(/^(?:o|offset|parallel)\s+(-?\d+(?:[.,]\d+)?)$/))) return { kind: "edit", op: "offset", d: num(mm[1]) };
  if ((mm = t.match(/^(?:co|cp|copy|kopi|kopiér)\s+(-?\d+(?:[.,]\d+)?)$/))) return { kind: "edit", op: "copy", d: num(mm[1]) };
  if ((mm = t.match(/^(?:ro|rotate|drej)(?:\s+(-?\d+))?$/))) return { kind: "edit", op: "rotate", d: mm[1] ? num(mm[1]) : 90 };
  if ((mm = t.match(/^(?:mi|mirror|spejl)(?:\s+(x|y))?$/))) return { kind: "edit", op: "mirror", axis: mm[1] || "x" };
  if ((mm = t.match(/^(?:br|break|del)\s+(\d+(?:[.,]\d+)?)$/))) return { kind: "edit", op: "break", d: num(mm[1]) };
  if (["j", "join", "saml"].includes(t)) return { kind: "edit", op: "join" };
  if (["vt", "vægtype", "type"].includes(t)) return { kind: "vtype" };
  if (["tr", "trim", "skær"].includes(t)) return { kind: "tool", tool: "trim" };
  if (["fi", "fillet", "hjørne", "hj"].includes(t)) return { kind: "tool", tool: "fillet" };
  if (["dim", "md", "mållinje", "dli"].includes(t)) return { kind: "tool", tool: "dim" };
  if (["af", "afst", "afstand", "lås", "gc", "con"].includes(t)) return { kind: "tool", tool: "afst" };
  if (["gå igennem", "gennemgå", "audit", "ret selv"].includes(t)) return { kind: "gennem" };
  if (["aa", "area", "areal"].includes(t)) return { kind: "tool", tool: "area" };
  if (["dimclear", "slet mål", "dc"].includes(t)) return { kind: "dimclear" };
  if ((mm = t.match(/^(?:ex|extend|forlæng)(?:\s+(1|2))?$/))) return { kind: "edit", op: "extend", end: mm[1] ? +mm[1] : 2 };
  if ((mm = t.match(/^(?:ar|array|række)\s+(\d+)\s*[x×*,;]\s*(-?\d+(?:[.,]\d+)?)$/))) return { kind: "edit", op: "array", count: +mm[1], d: num(mm[2]) };
  if ((mm = t.match(/^(?:l|længde|len)\s+(\d+(?:[.,]\d+)?)$/))) return { kind: "set", key: "len", value: num(mm[1]) };
  if ((mm = t.match(/^(?:tyk|t)\s+(\d+(?:[.,]\d+)?)$/))) return { kind: "set", key: "thickness", value: num(mm[1]) };
  if ((mm = t.match(/^@(-?\d+(?:\.\d+)?)\s*<\s*(-?\d+(?:\.\d+)?)$/))) {
    if (!start) return { kind: "error", text: "Angiv først et startpunkt" };
    const a = num(mm[2]) * Math.PI / 180, L2 = num(mm[1]);
    return { kind: "point", p: [r3(start[0] + Math.cos(a) * L2), r3(start[1] + Math.sin(a) * L2)] };
  }
  if ((mm = t.match(/^(\d{1,2}),(\d{1,3})\s*(m)?$/)) && (mm[3] || +mm[1] < 50)) t2 = mm[1] + "." + mm[2] + "m"; // "4,5" = 4,5 m (dansk decimalkomma)
  if (t2) return parseCommand(t2, { start, dir });
  if ((mm = t.match(/^(@)?(-?\d+(?:\.\d+)?)\s*[,;]\s*(-?\d+(?:\.\d+)?)$/))) {
    const x = num(mm[2]), y = num(mm[3]);
    if (mm[1]) { if (!start) return { kind: "error", text: "Angiv først et startpunkt" }; return { kind: "point", p: [r3(start[0] + x), r3(start[1] + y)], rel: [x, y] }; }
    return { kind: "point", p: [x, y] };
  }
  if ((mm = t.match(/^(\d+(?:[.,]\d+)?)\s*(m|cm|mm)?$/))) {
    let L2 = num(mm[1]); if (mm[2] === "m" || (!mm[2] && L2 < 50)) L2 *= 1000; else if (mm[2] === "cm") L2 *= 10;
    if (!start) return { kind: "length", value: L2 };
    const d = Math.hypot(dir[0], dir[1]) || 1;
    return { kind: "point", p: [r3(start[0] + dir[0] / d * L2), r3(start[1] + dir[1] / d * L2)], length: L2 };
  }
  return { kind: "error", text: `Ukendt kommando: ${input}` };
}
const num = (s) => Number(String(s).replace(",", "."));

export function measure([x0, y0], [x1, y1]) {
  const dx = x1 - x0, dy = y1 - y0;
  return { dx: r3(dx), dy: r3(dy), length: r3(Math.hypot(dx, dy)) };
}

/** Fortryd/gentag. Gemmer hele modeller (de er små) – maks. `limit` trin. */
export class History {
  constructor(initial, limit = 60) { this.past = []; this.future = []; this.present = initial; this.limit = limit; }
  push(m) {
    this.past.push(this.present);
    if (this.past.length > this.limit) this.past.shift();
    this.present = m; this.future = [];
    return m;
  }
  undo() { if (!this.past.length) return null; this.future.push(this.present); this.present = this.past.pop(); return this.present; }
  redo() { if (!this.future.length) return null; this.past.push(this.present); this.present = this.future.pop(); return this.present; }
  get canUndo() { return this.past.length > 0; }
  get canRedo() { return this.future.length > 0; }
}

// ---------------- glTF 2.0 (3D til web, Blender, SketchUp, Windows 3D Viewer) ----------------
const GLTF_COLORS = { wall: [0.92, 0.91, 0.88, 1], roof: [0.55, 0.22, 0.18, 1], slab: [0.6, 0.6, 0.62, 1] };

/** Selvstændig .gltf (JSON med indlejret buffer). Meter, Y op. Én mesh-primitive pr. materialegruppe. */
export function toGLTF(m) {
  const { vertices: V, faces: F } = mesh3d(m);
  const groups = {};
  for (const f of F) {
    const v = (f.v || []).filter((i) => V[i]);
    if (v.length < 3) continue;
    const key = /roof/i.test(f.g) ? "roof" : /slab|floor/i.test(f.g) ? "slab" : "wall";
    const tris = (groups[key] ||= []);
    tris.push([v[0], v[1], v[2]]);
    if (v.length === 4) tris.push([v[0], v[2], v[3]]);
  }
  const conv = ([x, y, z]) => [x / 1000, z / 1000, -y / 1000];
  const chunks = [], bufferViews = [], accessors = [], primitives = [], materials = [];
  let offset = 0;
  const push = (arr, target) => {
    const bytes = new Uint8Array(arr.buffer);
    chunks.push(bytes);
    bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: bytes.length, target });
    offset += bytes.length;
    while (offset % 4) { chunks.push(new Uint8Array(1)); offset++; }
    return bufferViews.length - 1;
  };
  for (const [key, tris] of Object.entries(groups)) {
    // Flade normaler: hver trekant får egne hjørner
    const pos = new Float32Array(tris.length * 9), nor = new Float32Array(tris.length * 9);
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    tris.forEach((t, k) => {
      const p = t.map((i) => conv(V[i]));
      const u = p[1].map((c, a) => c - p[0][a]), w = p[2].map((c, a) => c - p[0][a]);
      let n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
      const L = Math.hypot(...n) || 1; n = n.map((c) => c / L);
      p.forEach((q, j) => {
        pos.set(q, k * 9 + j * 3); nor.set(n, k * 9 + j * 3);
        for (let a = 0; a < 3; a++) { min[a] = Math.min(min[a], q[a]); max[a] = Math.max(max[a], q[a]); }
      });
    });
    const pv = push(pos, 34962), nv = push(nor, 34962);
    accessors.push({ bufferView: pv, componentType: 5126, count: tris.length * 3, type: "VEC3", min, max });
    accessors.push({ bufferView: nv, componentType: 5126, count: tris.length * 3, type: "VEC3" });
    materials.push({ name: key, pbrMetallicRoughness: { baseColorFactor: GLTF_COLORS[key], metallicFactor: 0, roughnessFactor: 0.9 }, doubleSided: true });
    primitives.push({ attributes: { POSITION: accessors.length - 2, NORMAL: accessors.length - 1 }, material: materials.length - 1, mode: 4 });
  }
  const all = new Uint8Array(offset);
  let o = 0; for (const c of chunks) { all.set(c, o); o += c.length; }
  const b64 = typeof Buffer !== "undefined" ? Buffer.from(all).toString("base64")
    : btoa(Array.from(all, (b) => String.fromCharCode(b)).join(""));
  return JSON.stringify({
    asset: { version: "2.0", generator: "Jarvis CAD" },
    scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0, name: "Bygning" }],
    meshes: [{ name: "Bygning", primitives }], materials, accessors, bufferViews,
    buffers: [{ byteLength: offset, uri: "data:application/octet-stream;base64," + b64 }],
  });
}

// ---------------- Rediger som i BricsCAD: OFFSET, ROTATE, MIRROR, BREAK, JOIN, EXTEND, ARRAY ----------------
const along2 = (w) => { const g = wallGeom(w); return g; };

/** OFFSET: parallel kopi af en væg i afstanden d (mm, + = venstre normal). */
export function offsetWall(m, i, d) {
  const w = m.walls?.[i]; if (!w) throw new Error("Væggen findes ikke");
  if (!d) throw new Error("Angiv en afstand");
  const g = along2(w), n = clone(m);
  n.walls.push({ ...clone(w), openings: [], x1: r3(w.x1 + g.nx * d), y1: r3(w.y1 + g.ny * d), x2: r3(w.x2 + g.nx * d), y2: r3(w.y2 + g.ny * d) });
  return n;
}

/** ROTATE: drej en væg 90° (eller -90°) om sit midtpunkt. */
export function rotateWall(m, i, deg = 90) {
  const w = m.walls?.[i]; if (!w) throw new Error("Væggen findes ikke");
  const cx = (w.x1 + w.x2) / 2, cy = (w.y1 + w.y2) / 2, a = (deg * Math.PI) / 180, c = Math.round(Math.cos(a) * 1e6) / 1e6, s = Math.round(Math.sin(a) * 1e6) / 1e6;
  const R = (x, y) => [r3(cx + (x - cx) * c - (y - cy) * s), r3(cy + (x - cx) * s + (y - cy) * c)];
  const n = clone(m), [x1, y1] = R(w.x1, w.y1), [x2, y2] = R(w.x2, w.y2);
  Object.assign(n.walls[i], { x1, y1, x2, y2 });
  return n;
}

/** MIRROR: spejl vægge (alle hvis idx mangler) om en lodret (axis "x", værdi = x) eller vandret linje. copy = behold originalen. */
export function mirrorWalls(m, { axis = "x", at = 0, idx = null, copy = true } = {}) {
  const pick = idx ?? (m.walls || []).map((_, k) => k), n = clone(m);
  const F = (x, y) => (axis === "x" ? [r3(2 * at - x), y] : [x, r3(2 * at - y)]);
  const made = pick.map((k) => { const w = clone(m.walls[k]); const [x1, y1] = F(w.x1, w.y1), [x2, y2] = F(w.x2, w.y2); const g0 = wallGeom(m.walls[k]); return { ...w, x1: x2, y1: y2, x2: x1, y2: y1, openings: (w.openings || []).map((o) => ({ ...o, pos: r3(g0.len - o.pos) })) }; });
  if (copy) n.walls.push(...made); else pick.forEach((k, j) => (n.walls[k] = made[j]));
  return n;
}

/** BREAK: del en væg i to ved afstanden pos (mm fra start). Åbninger fordeles; en åbning over bruddet giver fejl. */
export function breakWall(m, i, pos) {
  const w = m.walls?.[i]; if (!w) throw new Error("Væggen findes ikke");
  const g = wallGeom(w);
  if (pos < MIN_WALL || pos > g.len - MIN_WALL) throw new Error("Bruddet skal ligge mindst 10 cm fra enderne");
  if ((w.openings || []).some((o) => Math.abs(o.pos - pos) < o.width / 2)) throw new Error("Der sidder en åbning, hvor væggen skal deles");
  const p = [r3(w.x1 + g.ux * pos), r3(w.y1 + g.uy * pos)], n = clone(m);
  n.walls[i] = { ...clone(w), x2: p[0], y2: p[1], openings: (w.openings || []).filter((o) => o.pos < pos).map(clone) };
  n.walls.splice(i + 1, 0, { ...clone(w), x1: p[0], y1: p[1], openings: (w.openings || []).filter((o) => o.pos > pos).map((o) => ({ ...clone(o), pos: r3(o.pos - pos) })) });
  return n;
}

/** JOIN: sæt to vægge på linje (samme type, mødes i ét punkt) sammen til én. */
export function joinWalls(m, i, k) {
  const a = m.walls?.[i], b = m.walls?.[k]; if (!a || !b || i === k) throw new Error("Vælg to vægge");
  const ga = wallGeom(a), gb = wallGeom(b);
  if (Math.abs(ga.ux * gb.uy - ga.uy * gb.ux) > 1e-6) throw new Error("Væggene ligger ikke på linje");
  const pts = [[a.x1, a.y1], [a.x2, a.y2], [b.x1, b.y1], [b.x2, b.y2]];
  const proj = (p) => (p[0] - a.x1) * ga.ux + (p[1] - a.y1) * ga.uy, off = (p) => Math.abs((p[0] - a.x1) * ga.nx + (p[1] - a.y1) * ga.ny);
  if (off([b.x1, b.y1]) > 5) throw new Error("Væggene ligger ikke på samme linje");
  const s = pts.reduce((q, p) => (proj(p) < proj(q) ? p : q)), e = pts.reduce((q, p) => (proj(p) > proj(q) ? p : q));
  const gap = Math.max(proj([b.x1, b.y1]), proj([b.x2, b.y2])) < 0 ? -Math.max(proj([b.x1, b.y1]), proj([b.x2, b.y2])) : Math.min(proj([b.x1, b.y1]), proj([b.x2, b.y2])) - ga.len;
  if (gap > 5) throw new Error("Væggene mødes ikke – brug Forlæng først");
  const shiftA = proj([a.x1, a.y1]) - proj(s), shiftB = proj(gb.ux * ga.ux + gb.uy * ga.uy > 0 ? [b.x1, b.y1] : [b.x2, b.y2]) - proj(s);
  const flipB = gb.ux * ga.ux + gb.uy * ga.uy < 0;
  const ops = [...(a.openings || []).map((o) => ({ ...clone(o), pos: r3(o.pos + shiftA) })), ...(b.openings || []).map((o) => ({ ...clone(o), pos: r3((flipB ? gb.len - o.pos : o.pos) + shiftB) }))];
  const n = clone(m); n.walls[i] = { ...clone(a), x1: r3(s[0]), y1: r3(s[1]), x2: r3(e[0]), y2: r3(e[1]), openings: ops.sort((p, q) => p.pos - q.pos) };
  n.walls.splice(k, 1);
  return n;
}

/** EXTEND: forlæng en vægs nærmeste ende til den første væg, den rammer (op til maxLen mm). end = 1 | 2. */
export function extendWall(m, i, end = 2, maxLen = 20000) {
  const w = m.walls?.[i]; if (!w) throw new Error("Væggen findes ikke");
  const g = wallGeom(w), dir = end === 2 ? [g.ux, g.uy] : [-g.ux, -g.uy], p = end === 2 ? [w.x2, w.y2] : [w.x1, w.y1];
  let best = null;
  (m.walls || []).forEach((v, k) => {
    if (k === i) return;
    const ex = v.x2 - v.x1, ey = v.y2 - v.y1, den = dir[0] * ey - dir[1] * ex; if (Math.abs(den) < 1e-9) return;
    const t = ((v.x1 - p[0]) * ey - (v.y1 - p[1]) * ex) / den, u = ((v.x1 - p[0]) * dir[1] - (v.y1 - p[1]) * dir[0]) / den;
    if (t > 1 && t <= maxLen && u >= -1e-6 && u <= 1 + 1e-6 && (!best || t < best.t)) best = { t, k };
  });
  if (!best) throw new Error("Ingen væg at forlænge til");
  const q = [r3(p[0] + dir[0] * best.t), r3(p[1] + dir[1] * best.t)], n = clone(m);
  if (end === 2) Object.assign(n.walls[i], { x2: q[0], y2: q[1] });
  else { Object.assign(n.walls[i], { x1: q[0], y1: q[1] }); n.walls[i].openings = (w.openings || []).map((o) => ({ ...clone(o), pos: r3(o.pos + best.t) })); }
  return n;
}

/** ARRAY: kopiér en væg count gange med afstanden d vinkelret (fx spær, skillevægge, stolper). */
export function arrayWall(m, i, count, d) {
  if (!(count >= 1 && count <= 50)) throw new Error("Antal skal være 1–50");
  const g = wallGeom(m.walls[i]); let n = m;
  for (let k = 1; k <= count; k++) n = copyWall(n, i, g.nx * d * k, g.ny * d * k);
  return n;
}

/** Skæringspunkt mellem to uendelige linjer gennem vægge a og b (null hvis parallelle). t = parameter på a (0..1 = inde i a). */
export function lineHit(a, b) {
  const dx = a.x2 - a.x1, dy = a.y2 - a.y1, ex = b.x2 - b.x1, ey = b.y2 - b.y1, den = dx * ey - dy * ex;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((b.x1 - a.x1) * ey - (b.y1 - a.y1) * ex) / den, u = ((b.x1 - a.x1) * dy - (b.y1 - a.y1) * dx) / den;
  return { x: r3(a.x1 + dx * t), y: r3(a.y1 + dy * t), t, u };
}

/** TRIM: skær væggens ende (end 1|2) tilbage til den nærmeste væg, den krydser. */
export function trimWall(m, i, end = 2) {
  const w = m.walls?.[i]; if (!w) throw new Error("Væggen findes ikke");
  const cuts = [];
  (m.walls || []).forEach((v, k) => { if (k === i) return; const h = lineHit(w, v); if (h && h.t > 0.001 && h.t < 0.999 && h.u >= -1e-6 && h.u <= 1 + 1e-6) cuts.push(h); });
  if (!cuts.length) throw new Error("Væggen krydser ingen anden væg – intet at skære til");
  const h = end === 2 ? cuts.reduce((p, q) => (q.t > p.t ? q : p)) : cuts.reduce((p, q) => (q.t < p.t ? q : p));
  const n = clone(m), g = wallGeom(w), cutLen = end === 2 ? g.len * h.t : g.len * (1 - h.t);
  if (end === 2) Object.assign(n.walls[i], { x2: h.x, y2: h.y }); else Object.assign(n.walls[i], { x1: h.x, y1: h.y });
  const shift = end === 1 ? g.len * h.t : 0;
  n.walls[i].openings = (w.openings || []).map((o) => ({ ...clone(o), pos: r3(o.pos - shift) })).filter((o) => o.pos - o.width / 2 >= 0 && o.pos + o.width / 2 <= cutLen);
  if (cutLen < MIN_WALL) throw new Error("Væggen ville blive for kort");
  return n;
}

/** FILLET (radius 0): lad to vægge mødes i et skarpt hjørne – den nærmeste ende af hver forlænges/afkortes til skæringen. */
export function filletWalls(m, i, k) {
  const a = m.walls?.[i], b = m.walls?.[k]; if (!a || !b || i === k) throw new Error("Vælg to forskellige vægge");
  const h = lineHit(a, b); if (!h) throw new Error("Væggene er parallelle");
  const n = clone(m);
  for (const [idx, w] of [[i, a], [k, b]]) {
    const d1 = Math.hypot(w.x1 - h.x, w.y1 - h.y), d2 = Math.hypot(w.x2 - h.x, w.y2 - h.y);
    if (d1 < d2) { const g = wallGeom(w), shift = (h.x - w.x1) * g.ux + (h.y - w.y1) * g.uy; Object.assign(n.walls[idx], { x1: h.x, y1: h.y }); n.walls[idx].openings = (w.openings || []).map((o) => ({ ...clone(o), pos: r3(o.pos - shift) })); }
    else Object.assign(n.walls[idx], { x2: h.x, y2: h.y });
    if (wallGeom(n.walls[idx]).len < MIN_WALL) throw new Error("En af væggene ville blive for kort");
  }
  return fixOpenings(n);
}

/** Faste mållinjer (DIM): gemmes i m.dims og vises i planen og på tegningsarket. */
export function addDim(m, a, b, off = 600) {
  if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 10) throw new Error("Målet er for kort");
  const n = clone(m); n.dims = [...(n.dims || []), { a: [r3(a[0]), r3(a[1])], b: [r3(b[0]), r3(b[1])], off }];
  return n;
}
export function removeDims(m) { const n = clone(m); n.dims = []; return n; }

/** Geometri for en mållinje: forskudte endepunkter, hjælpelinjer og tekstplacering. */
export function dimLine({ a, b, off = 600 }) {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / L, ny = (b[0] - a[0]) / L;
  const A = [a[0] + nx * off, a[1] + ny * off], B = [b[0] + nx * off, b[1] + ny * off];
  return { A, B, ext: [[a, [A[0] + nx * 120, A[1] + ny * 120]], [b, [B[0] + nx * 120, B[1] + ny * 120]]], mid: [(A[0] + B[0]) / 2 + nx * 140, (A[1] + B[1]) / 2 + ny * 140], len: Math.round(L), ang: (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI };
}

/** Areal (m²) og omkreds (m) af en polygon i mm. */
export function polyAreaM2(pts) {
  if (!pts || pts.length < 3) return { area: 0, perim: 0 };
  let s = 0, p = 0;
  for (let k = 0; k < pts.length; k++) { const a = pts[k], b = pts[(k + 1) % pts.length]; s += a[0] * b[1] - b[0] * a[1]; p += Math.hypot(b[0] - a[0], b[1] - a[1]); }
  return { area: Math.round(Math.abs(s) / 2 / 1e4) / 100, perim: Math.round(p / 10) / 100 };
}
