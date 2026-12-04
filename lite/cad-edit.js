// Redigering af CAD-modellen: snap, vægge, åbninger, rumtekster, mål og fortryd/gentag.
// Rene funktioner der returnerer en NY model (den gamle ændres aldrig) – så fortryd er trivielt og alt kan testes.
import { mesh3d, r3, wallGeom } from "./cad.js";

const clone = (m) => JSON.parse(JSON.stringify(m));
const DEFAULT_T = { ext: 300, int: 108 };
export const MIN_WALL = 100;

/** Snap til nærmeste vægende (inden for tol) ellers til gitteret. Returnerer {x, y, kind}. */
export function snap([x, y], m, { grid = 100, tol = 250 } = {}) {
  let best = null, bd = tol;
  for (const w of m?.walls || []) {
    for (const [px, py] of [[w.x1, w.y1], [w.x2, w.y2]]) {
      const d = Math.hypot(px - x, py - y);
      if (d <= bd) { bd = d; best = { x: px, y: py, kind: "endpoint" }; }
    }
  }
  if (best) return best;
  if (!grid) return { x, y, kind: "free" };
  return { x: Math.round(x / grid) * grid, y: Math.round(y / grid) * grid, kind: "grid" };
}

/** Lås til vandret/lodret ud fra den største komponent (modellen understøtter akseparallelle vægge). */
export function ortho([x0, y0], [x1, y1]) {
  return Math.abs(x1 - x0) >= Math.abs(y1 - y0) ? [x1, y0] : [x0, y1];
}

export function addWall(m, p0, p1, type = "ext", thickness) {
  const [x1, y1] = p0, [x2, y2] = ortho(p0, p1);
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
