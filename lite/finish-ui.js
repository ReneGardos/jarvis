// Fanen Indretning: stil, gulve og vægge pr. rum, møblering i rigtige mål, fri plads omkring møblerne og mængder.
// Regnearbejdet ligger i finishes.js; her er kun skærmen. Tegningen her er lys (som en salgsopstilling), så materialerne kan ses.
import * as F from "./finishes.js";
import { CATALOG, symbolSVG } from "./cad-items.js";
import { bounds, doorSwing } from "./cad.js";

const esc = (t) => String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const dk = (v, n = 1) => v.toFixed(n).replace(".", ","), hex = (n) => "#" + n.toString(16).padStart(6, "0");
export const CSS = `
.in-h { margin: 0 0 4px; font-size: 19px; } .in-sub { margin: 0 0 12px; font-size: 13.5px; line-height: 1.45; color: var(--muted); }
.in-stil { display: flex; gap: 8px; overflow-x: auto; scrollbar-width: none; margin: 0 -2px 12px; padding: 2px; } .in-stil::-webkit-scrollbar { display: none; }
.in-stil button { flex: 0 0 150px; text-align: left; padding: 9px 11px; border-radius: 14px; border: 1px solid var(--line); background: var(--panel2); color: var(--text); font: inherit; cursor: pointer; }
.in-stil button b { display: block; font-size: 14px; margin-top: 6px; } .in-stil button small { display: block; color: var(--muted); font-size: 11.5px; line-height: 1.3; white-space: normal; }
.in-stil button[aria-selected="true"] { border-color: var(--accent); background: rgba(64, 224, 255, .12); box-shadow: 0 0 0 1px rgba(64, 224, 255, .25); }
.in-sw { display: flex; height: 22px; border-radius: 6px; overflow: hidden; } .in-sw i { flex: 1; }
.in-chips.in-filter { margin: 0 0 12px; }
.in-oenske textarea { width: 100%; box-sizing: border-box; padding: 11px 12px; border-radius: 12px; border: 1px solid var(--line); background: var(--panel); color: var(--text); font: 400 16px/1.4 Inter, system-ui, sans-serif; resize: vertical; } .in-acts button { min-height: 44px; }
.in-chips button.pri { background: var(--accent); color: #04121a; border-color: transparent; }
.in-tjek header { display: flex; gap: 12px; align-items: center; } .in-tjek h4 { margin: 0 0 2px; } .in-ring { flex: 0 0 auto; color: var(--text); } .in-ring circle:nth-child(2) { transition: stroke-dasharray .5s; }
.in-kar { display: grid; grid-template-columns: repeat(auto-fill, minmax(84px, 1fr)); gap: 6px; margin-top: 10px; } .in-kar button { display: grid; justify-items: center; gap: 3px; min-width: 0; padding: 7px 4px; border: 0; border-radius: 12px; background: var(--panel); color: var(--text); font: 500 12px/1.2 Inter, system-ui, sans-serif; cursor: pointer; } .in-kar span { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.in-rumtjek { display: flex; gap: 12px; align-items: center; margin-top: 10px; } .in-rumtjek p { margin: 2px 0; font-size: 13px; line-height: 1.4; } .in-rumtjek .ok { color: #3ecf8e; }
.in-bland summary { min-height: 44px; display: flex; align-items: center; cursor: pointer; font: 650 15px Inter, system-ui, sans-serif; } .in-bland summary::after { content: "▾"; margin-left: auto; color: var(--muted); } .in-bland[open] summary::after { content: "▴"; }
.in-prik { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 6px; } .in-prik button { width: 44px; height: 44px; padding: 5px; border-radius: 50%; border: 2px solid transparent; background: none; cursor: pointer; } .in-prik i { display: block; width: 100%; height: 100%; border-radius: 50%; border: 1px solid rgba(128, 128, 128, .45); } .in-prik button[aria-pressed="true"] { border-color: var(--accent); }
.in-acts { display: grid; grid-template-columns: repeat(2, 1fr); gap: 8px; margin-bottom: 12px; }
.in-acts button { padding: 11px 8px; border-radius: 12px; border: 1px solid var(--line); background: var(--panel2); color: var(--text); font: 650 14px Inter, system-ui, sans-serif; cursor: pointer; }
.in-foelg { display: flex; gap: 10px; align-items: center; min-height: 44px; margin: 0 2px 12px; font: 500 14px/1.35 Inter, system-ui, sans-serif; color: var(--text); cursor: pointer; } .in-foelg input { width: 22px; height: 22px; flex: 0 0 auto; accent-color: var(--accent); }
.in-acts button.pri { background: var(--accent); color: #04121a; border-color: transparent; }
.in-plan { margin: 0 0 6px; padding: 6px; border-radius: 14px; background: #f4f2ed; border: 1px solid var(--line); } .in-plan svg { display: block; width: 100%; height: auto; max-height: 62vh; }
.in-it { fill: #fff; fill-opacity: .92; stroke: #3a3f46; } .in-it .soft { fill: #e3e8ec; }
.in-leg { display: flex; flex-wrap: wrap; gap: 6px 14px; font-size: 12px; color: var(--muted); margin: 0 2px 14px; } .in-leg i { display: inline-block; width: 16px; height: 3px; border-radius: 2px; vertical-align: middle; margin-right: 5px; }
.in-card { border: 1px solid var(--line); border-radius: 16px; padding: 12px; margin-bottom: 12px; background: var(--panel2); } .in-card h4 { margin: 0 0 8px; font-size: 15.5px; }
.in-rum { padding: 10px 0; border-top: 1px solid var(--line); } .in-rum:first-of-type { border-top: 0; padding-top: 0; }
.in-rum header { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; } .in-rum header b { font-size: 14.5px; } .in-rum header span { font-size: 12.5px; color: var(--muted); white-space: nowrap; }
.in-rum .in-sel { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 7px; } .in-rum label { display: block; font-size: 11px; letter-spacing: .05em; text-transform: uppercase; color: var(--muted); }
.in-rum select { width: 100%; margin-top: 3px; padding: 8px; border-radius: 10px; border: 1px solid var(--line); background: var(--panel); color: var(--text); font: inherit; font-size: 13.5px; }
.in-fit { margin: 7px 0 0; font-size: 12.5px; line-height: 1.35; } .in-fit.ok { color: #3ecf8e; } .in-fit.smal { color: #ffb020; } .in-fit.trang { color: #ff6b6b; } .in-fit.tom { color: var(--muted); }
.in-list { margin: 0; padding: 0; list-style: none; font-size: 13.5px; } .in-list li { display: flex; justify-content: space-between; gap: 10px; padding: 7px 0; border-top: 1px solid var(--line); } .in-list li:first-child { border-top: 0; }
.in-list li span { color: var(--muted); text-align: right; white-space: nowrap; } .in-list small { display: block; color: var(--muted); font-size: 12px; }
.in-note { font-size: 12px; color: var(--muted); line-height: 1.45; margin: 8px 0 0; }
.in-hjem { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; } .in-hjem > div { display: grid; justify-items: center; gap: 2px; padding: 8px 0; min-width: 0; border-radius: 12px; background: var(--panel); border: 1px solid var(--line); font-size: 13px; } .in-hjem span { display: flex; align-items: center; gap: 0; } .in-hjem b { min-width: 20px; text-align: center; font-size: 16px; font-variant-numeric: tabular-nums; } .in-hjem span button { width: 40px; height: 40px; border-radius: 10px; border: 0; background: var(--panel2); color: var(--text); font-size: 20px; cursor: pointer; }
.in-chips { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px; } .in-chips button { min-height: 44px; padding: 0 14px; border-radius: 12px; border: 1px solid var(--line-strong, var(--line)); background: var(--panel); color: var(--text); font: 600 13.5px Inter, system-ui, sans-serif; cursor: pointer; } .in-chips button[aria-pressed="true"] { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent); background: var(--accent-soft, var(--panel2)); }
.in-stort { display: block; width: 100%; min-height: 54px; margin: 0 0 8px; border: 0; border-radius: 14px; background: var(--accent); color: var(--on-accent, #04121a); font: 700 16px Inter, system-ui, sans-serif; cursor: pointer; }
.in-rumnav { display: flex; gap: 6px; overflow-x: auto; scrollbar-width: none; margin: 0 -2px 12px; padding: 2px; } .in-rumnav::-webkit-scrollbar { display: none; } .in-rumnav button { flex: 0 0 auto; min-height: 44px; padding: 0 14px; border: 0; border-radius: 11px; background: transparent; color: var(--muted); font: 600 13.5px Inter, system-ui, sans-serif; cursor: pointer; } .in-rumnav button[aria-selected="true"] { background: var(--text); color: var(--bg, #fff); }
.in-bud { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 10px; } .in-bud button { display: grid; align-content: start; gap: 5px; padding: 6px 6px 10px; border-radius: 14px; border: 1px solid var(--line-strong, var(--line)); background: var(--panel); color: var(--text); text-align: left; font: 400 12.5px/1.35 Inter, system-ui, sans-serif; cursor: pointer; } .in-bud button[aria-pressed="true"] { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent); } .in-bud svg { display: block; width: 100%; height: 130px; border-radius: 9px; background: #f4f2ed; } .in-bud b { padding: 0 4px; font-size: 13.5px; } .in-bud span { padding: 0 4px; color: var(--muted); } .in-bud em { padding: 0 4px; font-style: normal; color: var(--warn, #b25c00); }
.in-lab { margin: 16px 0 8px; font-size: 13.5px; font-weight: 650; } .in-tre { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; } .in-tre label { font-size: 12.5px; color: var(--muted); } .in-tre select { width: 100%; min-height: 44px; margin-top: 4px; padding: 0 10px; border-radius: 10px; border: 1px solid var(--line-strong, var(--line)); background: var(--panel); color: var(--text); font: inherit; font-size: 14px; } .in-tre svg { display: block; width: 100%; height: 34px; margin-top: 6px; border-radius: 8px; }
.in-plan [data-rumtryk] { cursor: pointer; } .in-plan rect.valgt, .in-plan polygon.valgt { stroke: #0b6fb0; stroke-width: 60; }
.in-svar { margin: 0 0 12px; padding: 12px; border-radius: 14px; background: var(--panel2); font-size: 13.5px; line-height: 1.5; } .in-svar ul { margin: 6px 0 0; padding: 0; list-style: none; } .in-svar li { padding: 5px 0; border-top: 1px solid var(--line); } .in-svar small { color: var(--muted); font-size: 12.5px; }
.in-say { display: flex; gap: 8px; align-items: center; } .in-say p { flex: 1; margin: 0; font-size: 13px; color: var(--muted); line-height: 1.4; } .in-say button { flex: 0 0 auto; padding: 10px 14px; border-radius: 999px; border: 1px solid var(--line); background: var(--panel); color: var(--text); font: 650 14px Inter, system-ui, sans-serif; cursor: pointer; }
`;

/** Lys plantegning med gulve i rigtigt mål, møbler og de steder, hvor der er smalt. */
export function finishPlan(m, rooms, cl, { w = 720 } = {}) {
  const b = bounds({ walls: m.walls }), pad = 450, vw = b.w + 2 * pad, vh = b.d + 2 * pad, px = vw / w;
  const fl = F.floorsSVG(m, rooms, { px, cls: "in-fl", uid: "inp" });
  const walls = (m.walls || []).map((wl) => {
    const len = Math.hypot(wl.x2 - wl.x1, wl.y2 - wl.y1) || 1, ux = (wl.x2 - wl.x1) / len, uy = (wl.y2 - wl.y1) / len, t = wl.thickness || (wl.type === "int" ? 108 : 300);
    const ops = (wl.openings || []).map((o) => { const a = [wl.x1 + ux * (o.pos - o.width / 2), wl.y1 + uy * (o.pos - o.width / 2)], e = [wl.x1 + ux * (o.pos + o.width / 2), wl.y1 + uy * (o.pos + o.width / 2)];
      return `<line x1="${a[0]}" y1="${-a[1]}" x2="${e[0]}" y2="${-e[1]}" stroke="#f4f2ed" stroke-width="${t + 20}"/>${o.type === "door" ? `${o.open || o.style === "garage" ? "" : doorSwing(o, a, e, { ux, uy, nx: -uy, ny: ux }).map((g) => `<polyline points="${g.map((p) => `${p[0].toFixed(0)},${(-p[1]).toFixed(0)}`).join(" ")}" fill="none" stroke="#6b7078" stroke-width="${px}"/>`).join("")}` : `<line x1="${a[0]}" y1="${-a[1]}" x2="${e[0]}" y2="${-e[1]}" stroke="#4d9bd6" stroke-width="${Math.max(px * 2, 50)}"/>`}`; }).join("");
    return `<line x1="${wl.x1}" y1="${-wl.y1}" x2="${wl.x2}" y2="${-wl.y2}" stroke="#23262b" stroke-width="${t}" stroke-linecap="square"/>${ops}`;
  }).join("");
  const items = (m.items || []).filter((t) => CATALOG[t.type]).sort((a, c) => (a.type === "taeppe" ? -1 : 0) - (c.type === "taeppe" ? -1 : 0)).map((t) => symbolSVG(t, { sw: px * 1.1, cls: "in-it" })).join("");
  const fs = 12.5 * px, names = rooms.map((r) => { const cx = (r.bbox.x0 + r.bbox.x1) / 2, cy = -(r.bbox.y0 + r.bbox.y1) / 2, rw = r.bbox.x1 - r.bbox.x0, small = rw < esc(r.name).length * fs * 0.62;
    const f1 = small ? fs * 0.8 : fs; return `<g font-family="Inter, system-ui, sans-serif" text-anchor="middle" paint-order="stroke" stroke="#f4f2ed" stroke-width="${f1 * 0.28}" stroke-opacity=".85"><text x="${cx}" y="${cy}" font-size="${f1}" font-weight="700" fill="#1b1d21">${esc(r.name)}</text><text x="${cx}" y="${cy + f1 * 1.15}" font-size="${f1 * 0.82}" fill="#3d4148">${dk((r.bbox.x1 - r.bbox.x0) / 1000, 2)} × ${dk((r.bbox.y1 - r.bbox.y0) / 1000, 2)} m</text></g>`; }).join("");
  return `<svg viewBox="${b.minX - pad} ${-(b.maxY + pad)} ${vw} ${vh}" role="img" aria-label="Plantegning med gulve, møbler og fri plads">${fl.defs}${fl.rects}${items}${walls}${names}${F.clearanceSVG(cl, { px })}</svg>`;
}

/** Ét rum tegnet tæt på, med de møbler et forslag vil sætte ind. */
export function rumTegning(m, r, ting, { w = 300 } = {}) {
  const B = r.bbox, pad = 260, vw = B.x1 - B.x0 + 2 * pad, vh = B.y1 - B.y0 + 2 * pad, uid = "rt" + (rtNr = (rtNr + 1) % 1e6), px = vw / w, fl = F.floorsSVG(m, [r], { px, cls: "in-fl", uid });
  const vaegge = (m.walls || []).filter((q) => !q.floor && Math.max(q.x1, q.x2) > B.x0 - 400 && Math.min(q.x1, q.x2) < B.x1 + 400 && Math.max(q.y1, q.y2) > B.y0 - 400 && Math.min(q.y1, q.y2) < B.y1 + 400).map((q) => { const len = Math.hypot(q.x2 - q.x1, q.y2 - q.y1) || 1, ux = (q.x2 - q.x1) / len, uy = (q.y2 - q.y1) / len, t = q.thickness || (q.type === "int" ? 108 : 300); return `<line x1="${q.x1}" y1="${-q.y1}" x2="${q.x2}" y2="${-q.y2}" stroke="#23262b" stroke-width="${t}" stroke-linecap="square"/>${(q.openings || []).map((o) => `<line x1="${q.x1 + ux * (o.pos - o.width / 2)}" y1="${-(q.y1 + uy * (o.pos - o.width / 2))}" x2="${q.x1 + ux * (o.pos + o.width / 2)}" y2="${-(q.y1 + uy * (o.pos + o.width / 2))}" stroke="${o.type === "door" ? "#f4f2ed" : "#bfe0f5"}" stroke-width="${t + 20}"/>`).join("")}`; }).join("");
  const T = [...ting].filter((t) => CATALOG[t.type]).sort((a, c) => (a.type === "taeppe" ? -1 : 0) - (c.type === "taeppe" ? -1 : 0)).map((t, i) => symbolSVG({ id: "f" + i, ...t }, { sw: px * 1.1, cls: "in-it" })).join("");
  return `<svg viewBox="${B.x0 - pad} ${-(B.y1 + pad)} ${vw} ${vh}" aria-hidden="true">${fl.defs}${fl.rects}${T}${vaegge}</svg>`;
}
let rtNr = 0;
export { renderIndret } from "./indret-ui.js";
