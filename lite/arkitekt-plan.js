// Lille plan til før/efter: vægge og rum. Nye eller flyttede vægge vises med farve, når der er en plan at sammenligne med.
import { bounds, wallGeom } from "./cad.js";
import { detectRooms } from "./cad-plan.js";
import { symbolSVG } from "./cad-items.js";
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
export function planSVGof(m, foer = null) {
  const b = bounds(m), f = foer ? bounds(foer) : b, x0 = Math.min(b.minX, f.minX) - 500, x1 = Math.max(b.maxX, f.maxX) + 500, y0 = Math.min(b.minY, f.minY) - 500, y1 = Math.max(b.maxY, f.maxY) + 500, fs = Math.max(330, (x1 - x0) / 36), key = (w) => [w.x1, w.y1, w.x2, w.y2].map((v) => Math.round(v / 10)).join(), gl = foer ? new Set(foer.walls.map(key)) : null; let s = "";
  for (const w of m.walls) { const g = wallGeom(w), t = (w.thickness || 200) / 2, ny = gl && !gl.has(key(w)), P = (d, o) => `${(w.x1 + g.ux * d + g.nx * o).toFixed(0)},${(-(w.y1 + g.uy * d + g.ny * o)).toFixed(0)}`; let c = -t; const seg = (a, z) => { if (z > a) s += `<polygon points="${P(a, t)} ${P(z, t)} ${P(z, -t)} ${P(a, -t)}" fill="${ny ? "#d9483b" : "currentColor"}"/>`; }; for (const o of [...(w.openings || [])].sort((p, q) => p.pos - q.pos)) { seg(c, o.pos - o.width / 2); c = o.pos + o.width / 2; } seg(c, g.len + t); }
  let rum = []; try { rum = detectRooms(m, 100); } catch {} for (const r of rum) if (r.area > 3) s += `<text x="${r.lx.toFixed(0)}" y="${(-r.ly).toFixed(0)}" font-size="${fs.toFixed(0)}" text-anchor="middle" fill="currentColor" opacity=".75">${esc(r.name)}</text>`;
  const gt = new Set((foer?.items || []).map((t) => t.id)); for (const t of [...(m.items || []), ...(m.nedefra || [])]) if (t.type === "trappe") s += `<g fill="none" stroke="${foer && !gt.has(t.id) ? "#d9483b" : "currentColor"}">${symbolSVG({ w: 900, d: 3000, ...t }, { sw: 45 })}</g>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x0} ${-y1} ${x1 - x0} ${y1 - y0}" role="img" aria-label="Plan">${s}</svg>`;
}
