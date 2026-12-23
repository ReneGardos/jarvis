// Etager: hver øvre etage kan have sin egen plan (indervægge, rumnavne, inventar og vinduer).
// Ydervæggene er fælles for hele huset og rettes i stueplanet.
import { upperOpenings, floorsOf } from "./cad.js";

const clone = (x) => JSON.parse(JSON.stringify(x ?? null));
export const levelName = (k) => (k ? `${k}. sal` : "Stue");

// Planen for én etage som en almindelig model, planeditoren kan tegne i
export function levelView(m, k) {
  if (!m || !k || k >= floorsOf(m)) return m;
  const lv = m.levels?.[k] || {}, ext = (m.walls || []).filter((w) => w.type !== "int"), ints = (m.walls || []).filter((w) => w.type === "int");
  const walls = [...ext.map((w, i) => ({ ...w, openings: clone(lv.ext?.[i]) || (w.openings || []).map(upperOpenings) })), ...(lv.walls ? clone(lv.walls) : clone(ints))];
  const { levels, floors, ...rest } = m;
  return { ...rest, walls, labels: clone(lv.labels) || clone(m.labels) || [], items: clone(lv.items) || [], _level: k };
}

// Gem en rettet etageplan tilbage i huset. Ydervæggenes placering kan ikke flyttes fra en øvre etage – kun deres vinduer.
export function mergeLevel(m, k, edited) {
  if (!m || !k || !edited) return edited || m;
  const ext = (m.walls || []).filter((w) => w.type !== "int"), eExt = (edited.walls || []).filter((w) => w.type !== "int");
  const same = eExt.length === ext.length && eExt.every((w, i) => Math.abs(w.x1 - ext[i].x1) + Math.abs(w.y1 - ext[i].y1) + Math.abs(w.x2 - ext[i].x2) + Math.abs(w.y2 - ext[i].y2) < 2);
  const prev = m.levels?.[k] || {};
  const lv = { ext: same ? eExt.map((w) => clone(w.openings) || []) : prev.ext, walls: clone((edited.walls || []).filter((w) => w.type === "int")), labels: clone(edited.labels) || [], items: clone(edited.items) || [] };
  return { ...m, levels: { ...(m.levels || {}), [k]: lv } };
}

// Sæt en trappe i øvre plan samme sted som i stueplanet, så hullet i dækket passer
export function stairsOf(m) { return (m?.items || []).filter((it) => it.type === "trappe"); }
