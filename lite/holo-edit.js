// Redigering i hologrammet ("Tony Stark"-tilstand): tryk på en væg, et vindue eller taget og ret det direkte i 3D –
// træk væggen ud/ind, sæt vinduer og døre i, gør dem bredere, skift tagtype, hæv vægge. Rene funktioner (testes i node).
import { wallGeom } from "./cad.js";
import { addOpening, deleteWall, moveOpening, moveWall, removeOpening } from "./cad-edit.js";
import { outwardSign } from "./cad-build.js";

const r50 = (v) => Math.round(v / 50) * 50;
export const ROOF_TYPES = [["gable", "Saddeltag"], ["hip", "Valmtag"], ["mono", "Ensidigt"], ["flat", "Fladt"]];
const clone = (m) => structuredClone(m);

/** Flyt væg i vinkelret ud (+) eller ind (−) i mm. Tilstødende vægge strækkes med. */
export function nudgeWall(m, i, mm) {
  const w = m.walls?.[i]; if (!w) throw new Error("Væggen findes ikke");
  const g = wallGeom(w), s = w.type === "int" ? 1 : outwardSign(w, m), d = r50(mm);
  return moveWall(m, i, Math.round(g.nx * s * d), Math.round(g.ny * s * d));
}

/** Flyt væg i ud fra et træk i planen (dx, dy i mm) – kun den vinkelrette del bruges, snappet til 50 mm. */
export function dragWall(m, i, dx, dy) {
  const w = m.walls?.[i]; if (!w) return m;
  const g = wallGeom(w), d = r50(dx * g.nx + dy * g.ny);
  return d ? moveWall(m, i, Math.round(g.nx * d), Math.round(g.ny * d)) : m;
}

/** Bredere/smallere åbning (centreret), holdt inden for væggen og fri af naboåbninger. */
export function resizeOpening(m, i, j, dw) {
  const n = clone(m), w = n.walls[i], o = w?.openings?.[j]; if (!o) throw new Error("Åbningen findes ikke");
  const len = wallGeom(w).len, others = w.openings.filter((_, k) => k !== j);
  let width = Math.max(500, Math.min(o.width + dw, len - 200));
  for (const e of others) { const room = Math.abs(e.pos - o.pos) - e.width / 2 - 50; width = Math.min(width, room * 2); }
  if (width < 500) throw new Error("Der er ikke plads til en bredere åbning");
  o.width = r50(width); o.pos = Math.min(Math.max(o.pos, o.width / 2 + 100), len - o.width / 2 - 100);
  return n;
}
export const shiftOpening = (m, i, j, d) => moveOpening(m, i, j, (m.walls[i].openings[j].pos || 0) + d);

/** Sæt et vindue eller en dør i midt på det ledigste stykke af væggen. */
export function insertOpening(m, i, type = "window") {
  const w = m.walls?.[i]; if (!w) throw new Error("Væggen findes ikke");
  const len = wallGeom(w).len, ops = [...(w.openings || [])].sort((a, b) => a.pos - b.pos);
  const gaps = []; let cur = 0;
  for (const o of ops) { gaps.push({ a: cur, b: o.pos - o.width / 2 }); cur = o.pos + o.width / 2; }
  gaps.push({ a: cur, b: len });
  const best = gaps.reduce((x, y) => (y.b - y.a > x.b - x.a ? y : x));
  return addOpening(m, i, (best.a + best.b) / 2, type);
}

export const removeSelected = (m, sel) => (sel?.kind === "opening" ? removeOpening(m, sel.i, sel.j) : sel?.kind === "wall" ? deleteWall(m, sel.i) : m);

export function setRoof(m, patch) { return { ...m, roof: { ...(m.roof || {}), ...patch } }; }
export function nextRoof(m) { const k = ROOF_TYPES.findIndex(([t]) => t === (m.roof?.type || "gable")); return setRoof(m, { type: ROOF_TYPES[(k + 1) % ROOF_TYPES.length][0] }); }
export function setWallHeight(m, h) { return { ...m, wallHeight: Math.max(2100, Math.min(4500, r50(h))) }; }

/** Tekst til panelet for det valgte. */
export function describe(m, sel) {
  const dk = (n) => (Math.round(n / 100) / 10).toFixed(1).replace(".", ",");
  if (!sel) return "";
  if (sel.kind === "roof") return `${ROOF_TYPES.find(([t]) => t === (m.roof?.type || "gable"))?.[1] || "Tag"} · ${m.roof?.type === "flat" ? "fladt" : `${m.roof?.pitch ?? 30}°`}`;
  const w = m.walls?.[sel.i]; if (!w) return "";
  if (sel.kind === "opening") { const o = w.openings?.[sel.j]; return o ? `${o.type === "door" ? "Dør" : "Vindue"} ${dk(o.width)} × ${dk(o.height)} m` : ""; }
  return `${w.type === "int" ? "Indervæg" : "Ydervæg"} ${dk(wallGeom(w).len)} m · ${(w.openings || []).length} åbninger`;
}
