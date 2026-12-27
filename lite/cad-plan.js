// Plantegning som et rigtigt tegningsark: rum med navn og areal (fundet ud fra væggene), målkæder på alle facader
// (åbninger, indervægge, samlet mål), snitlinjer, nordpil, målestok og titelfelt – til skærm og print i 1:100.
// Rene funktioner (testes i node). Mål i mm, y opad.
import { bueTekster } from "./bue-vaeg.js";
import { forskyd, gering, harSkraa, harSkraaVaeg, iPolygon, rumPolygoner, skraaMaal } from "./fri-form.js";
import { boks as detBoks, detaljeSVG, medNoter, synlige } from "./detalje.js";
import { bounds, plan2d, wallGeom, stacked, annexRects } from "./cad.js";
import { planLayers, roofThickness } from "./cad-build.js";
import { maerker } from "./vaegtype-ret.js";
import { symbolSVG } from "./cad-items.js";
import { synlige as synligeMoebler } from "./moebel-lag.js";
import { hoejdekanter, tagetage, tagflader } from "./tagetage.js";
import { facadeTerraen, terraen } from "./terraen.js";
import { sitePartsSVG, siteParts, udePattern, UDEMAT } from "./site-elements.js";
import { bedSVG, moebelSVG, personSVG, traeOpstalt, traeSVG, udeplan } from "./udeareal.js";
import { axesOf, openingSchedule } from "./cad-annot.js";
import { designOf, facadeOf, coverOf, facadePattern, coverPattern, windowPanes, rammeFarve, DOORS, WINDOWS } from "./design.js";
import { detaljeFarve, detaljer2d, flader, gavlFlade, harPro, kanter2d, proOf, vaegUdstyr, zoner } from "./design-pro.js";
import { udstyr2d } from "./design-udstyr.js";

export function detectRooms(m, cell = 50) {
  const ws = (m.walls || []).filter((w) => Math.hypot(w.x2 - w.x1, w.y2 - w.y1) > 1);
  if (!ws.length) return [];
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const w of ws) { minX = Math.min(minX, w.x1, w.x2); minY = Math.min(minY, w.y1, w.y2); maxX = Math.max(maxX, w.x1, w.x2); maxY = Math.max(maxY, w.y1, w.y2); }
  const pad = 600; minX -= pad; minY -= pad; maxX += pad; maxY += pad;
  let c = cell; while (((maxX - minX) / c) * ((maxY - minY) / c) > 600000) c *= 2;
  const nx = Math.ceil((maxX - minX) / c), ny = Math.ceil((maxY - minY) / c);
  const grid = new Uint8Array(nx * ny); // 0 fri, 1 væg, 2 ude, 3+ rum
  for (const w of ws) {
    const t = (w.thickness || (w.type === "ext" ? 300 : 108)) / 2;
    const len = Math.hypot(w.x2 - w.x1, w.y2 - w.y1), ux = (w.x2 - w.x1) / len, uy = (w.y2 - w.y1) / len;
    const ax = Math.min(w.x1, w.x2) - t, bx = Math.max(w.x1, w.x2) + t, ay = Math.min(w.y1, w.y2) - t, by = Math.max(w.y1, w.y2) + t;
    for (let j = Math.max(0, Math.floor((ay - minY) / c)); j <= Math.min(ny - 1, Math.ceil((by - minY) / c)); j++)
      for (let i = Math.max(0, Math.floor((ax - minX) / c)); i <= Math.min(nx - 1, Math.ceil((bx - minX) / c)); i++) {
        const px = minX + (i + 0.5) * c - w.x1, py = minY + (j + 0.5) * c - w.y1;
        const along = px * ux + py * uy, across = -px * uy + py * ux;
        if (along >= -t && along <= len + t && Math.abs(across) <= t + c * 0.5) grid[j * nx + i] = 1;
      }
  }
  const fill = (start, val) => {
    const stack = [start]; let n = 0, sx = 0, sy = 0, bx0 = nx, by0 = ny, bx1 = 0, by1 = 0;
    grid[start] = val;
    while (stack.length) {
      const k = stack.pop(), i = k % nx, j = (k - i) / nx; n++; sx += i; sy += j;
      if (i < bx0) bx0 = i; if (i > bx1) bx1 = i; if (j < by0) by0 = j; if (j > by1) by1 = j;
      for (const q of [i > 0 ? k - 1 : -1, i < nx - 1 ? k + 1 : -1, j > 0 ? k - nx : -1, j < ny - 1 ? k + nx : -1])
        if (q >= 0 && grid[q] === 0) { grid[q] = val; stack.push(q); }
    }
    return { n, sx, sy, bx0, by0, bx1, by1 };
  };
  fill(0, 2);
  const rooms = [];
  let id = 3;
  for (let k = 0; k < grid.length; k++) if (grid[k] === 0) {
    const f = fill(k, Math.min(255, id++));
    const area = (f.n * c * c) / 1e6;
    if (area < 0.6) continue;
    const toX = (i) => minX + (i + 0.5) * c, toY = (j) => minY + (j + 0.5) * c;
    // Rummets rigtige form som få rektangler (rækker med samme udstrækning slås sammen) – til gulve og vægflader i vinklede rum
    const rects = [], v = grid[k]; let open = [];
    for (let j = f.by0; j <= f.by1 + 1; j++) {
      const runs = []; if (j <= f.by1) for (let i = f.bx0; i <= f.bx1; i++) if (grid[j * nx + i] === v) { let e = i; while (e + 1 <= f.bx1 && grid[j * nx + e + 1] === v) e++; runs.push([i, e]); i = e; }
      const next = [];
      for (const o of open) { const hit = runs.find((q) => q[0] === o.i0 && q[1] === o.i1 && !q.used); if (hit) { hit.used = true; next.push(o); } else rects.push({ x0: minX + o.i0 * c, x1: minX + (o.i1 + 1) * c, y0: minY + o.j0 * c, y1: minY + j * c }); }
      for (const q of runs) if (!q.used) next.push({ i0: q[0], i1: q[1], j0: j });
      open = next;
    }
    rooms.push({ area: Math.round(area * 10) / 10, x: toX(f.sx / f.n), y: toY(f.sy / f.n), cells: f.n, val: grid[k], rects: rects.filter((q) => (q.x1 - q.x0) * (q.y1 - q.y0) > 4 * c * c),
      bbox: { x0: toX(f.bx0), y0: toY(f.by0), x1: toX(f.bx1), y1: toY(f.by1) }, _at: (x, y) => { const i = Math.floor((x - minX) / c), j = Math.floor((y - minY) / c); return i >= 0 && j >= 0 && i < nx && j < ny && grid[j * nx + i] === grid[k]; } });
  }
  // Firkantede rum måles præcist til væggenes inderside (gitteret alene rammer op til en celle ved siden af, og det kan ses i et lille bad)
  const faces = { x: [], y: [] };
  for (const w of ws) { const t = (w.thickness || (w.type === "ext" ? 300 : 108)) / 2, v = Math.abs(w.x1 - w.x2) < 1, h = Math.abs(w.y1 - w.y2) < 1; if (v) faces.x.push({ lo: w.x1 - t, hi: w.x1 + t, a: Math.min(w.y1, w.y2), b: Math.max(w.y1, w.y2) }); else if (h) faces.y.push({ lo: w.y1 - t, hi: w.y1 + t, a: Math.min(w.x1, w.x2), b: Math.max(w.x1, w.x2) }); }
  for (const r of rooms) {
    const B = r.bbox, nc = (Math.round((B.x1 - B.x0) / c) + 1) * (Math.round((B.y1 - B.y0) / c) + 1); if (r.cells !== nc) continue;
    // den inderste væg, der rører kanten, bestemmer – så rummet aldrig bliver målt ind i en væg
    const kant = (list, v, side, m0, m1) => { let best = null, len = 0; for (const f of list) { const o = Math.min(f.b, m1) - Math.max(f.a, m0); if (o < c * 2) continue; const k = side < 0 ? f.hi : f.lo; if (Math.abs(k - v) > c * 1.6) continue; len += o; if (best === null || (side < 0 ? k > best : k < best)) best = k; } return len >= (m1 - m0) * 0.5 ? best : null; };
    const q = { x0: kant(faces.x, B.x0, -1, B.y0, B.y1), x1: kant(faces.x, B.x1, 1, B.y0, B.y1), y0: kant(faces.y, B.y0, -1, B.x0, B.x1), y1: kant(faces.y, B.y1, 1, B.x0, B.x1) };
    if (Object.values(q).some((v) => v === null)) continue;
    r.bbox = q; r.area = Math.round(((q.x1 - q.x0) * (q.y1 - q.y0)) / 1e5) / 10; r.rects = [{ ...q }]; r.praecis = true;
  }
  // Skrå vægge: rummene som polygoner til væggenes inderside, med areal på komma
  if (harSkraaVaeg(m)) try { const Pl = rumPolygoner(m); for (const r of rooms) { const q = [...r.rects].sort((a, b) => (b.x1 - b.x0) * (b.y1 - b.y0) - (a.x1 - a.x0) * (a.y1 - a.y0))[0]; if (!q) continue; const p = Pl.find((z) => iPolygon(z.poly, (q.x0 + q.x1) / 2, (q.y0 + q.y1) / 2)); if (p && Math.abs(p.areal - r.area) < Math.max(0.6, p.areal * 0.12)) { r.poly = p.poly; r.area = Math.round(p.areal * 10) / 10; } } } catch { /* så bliver gitterets form */ }
  // Navngiv rum ud fra tekster/rum i modellen
  const named = [...(m.labels || []).map((l) => ({ x: l.x, y: l.y, text: l.text })), ...(m.rooms || []).map((r) => ({ x: (r.x0 + r.x1) / 2, y: (r.y0 + r.y1) / 2, text: r.name, type: r.type }))];
  for (const r of rooms) {
    const hit = named.find((l) => r._at(l.x, l.y));
    const bw = r.bbox.x1 - r.bbox.x0, bh = r.bbox.y1 - r.bbox.y0;
    r.name = hit?.text || (Math.max(bw, bh) / Math.max(1, Math.min(bw, bh)) > 3 ? "Gang" : "Rum");
    r.type = hit?.type || (m.rooms || []).find((q) => q.name === r.name)?.type || null;
    if (hit) { r.lx = hit.x; r.ly = hit.y; }
    else if (r._at(r.x, r.y)) { r.lx = r.x; r.ly = r.y; }
    else { r.lx = (r.bbox.x0 + r.bbox.x1) / 2; r.ly = (r.bbox.y0 + r.bbox.y1) / 2; }
    delete r._at; delete r.val;
  }
  return rooms.sort((a, b) => b.area - a.area);
}

// ---------------- Målkæder ----------------
/** Ydre facadelinjer (ydersiden af ydervæggene). */
export function outerBox(m) {
  const ws = (m.walls || []).filter((w) => w.type !== "int");
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const w of ws.length ? ws : m.walls || []) {
    const t = (w.thickness || 300) / 2;
    minX = Math.min(minX, Math.min(w.x1, w.x2) - t); maxX = Math.max(maxX, Math.max(w.x1, w.x2) + t);
    minY = Math.min(minY, Math.min(w.y1, w.y2) - t); maxY = Math.max(maxY, Math.max(w.y1, w.y2) + t);
  }
  return { minX, minY, maxX, maxY, w: maxX - minX, d: maxY - minY };
}

/**
 * Tre målkæder pr. facade, som på en arkitekttegning: 1) åbninger (hulmål), 2) indervægge/rum, 3) samlet ydermål.
 * Returnerer [{ side: "S"|"N"|"W"|"E", level: 1..3, pts: [koordinater langs facaden] }]. Akseparallelle vægge.
 */
export function dimChains(m) {
  const ob = outerBox(m);
  if (!isFinite(ob.w)) return [];
  const out = [], tol = 50;
  const sides = [
    { side: "S", horiz: true, line: (w) => Math.abs(w.y1 - w.y2) < 1 && Math.abs(Math.min(w.y1, w.y2) - (ob.minY + (w.thickness || 300) / 2)) < tol },
    { side: "N", horiz: true, line: (w) => Math.abs(w.y1 - w.y2) < 1 && Math.abs(w.y1 - (ob.maxY - (w.thickness || 300) / 2)) < tol },
    { side: "W", horiz: false, line: (w) => Math.abs(w.x1 - w.x2) < 1 && Math.abs(w.x1 - (ob.minX + (w.thickness || 300) / 2)) < tol },
    { side: "E", horiz: false, line: (w) => Math.abs(w.x1 - w.x2) < 1 && Math.abs(w.x1 - (ob.maxX - (w.thickness || 300) / 2)) < tol },
  ];
  const uniq = (a) => [...new Set(a.map((v) => Math.round(v)))].sort((x, y) => x - y);
  for (const S of sides) {
    const lo = S.horiz ? ob.minX : ob.minY, hi = S.horiz ? ob.maxX : ob.maxY;
    const ext = (m.walls || []).filter((w) => w.type !== "int" && S.line(w));
    if (!ext.length) continue;
    // 1) åbninger
    const op = [lo, hi];
    for (const w of ext) {
      let g; try { g = wallGeom(w); } catch { continue; }
      for (const o of w.openings || []) {
        const c = S.horiz ? w.x1 + g.ux * o.pos : w.y1 + g.uy * o.pos;
        op.push(c - o.width / 2, c + o.width / 2);
      }
    }
    if (op.length > 2) out.push({ side: S.side, level: 1, pts: uniq(op) });
    // 2) indervægge der rammer facaden (begge sider af væggen)
    const near = S.side === "S" ? ob.minY : S.side === "N" ? ob.maxY : S.side === "W" ? ob.minX : ob.maxX;
    const inner = [lo, hi];
    for (const w of m.walls || []) {
      if (w.type !== "int") continue;
      const vert = Math.abs(w.x1 - w.x2) < 1, hor = Math.abs(w.y1 - w.y2) < 1;
      if (S.horiz && vert) { const end = Math.abs(Math.min(w.y1, w.y2) - near) < 900 || Math.abs(Math.max(w.y1, w.y2) - near) < 900; if (end) { const t = (w.thickness || 100) / 2; inner.push(w.x1 - t, w.x1 + t); } }
      if (!S.horiz && hor) { const end = Math.abs(Math.min(w.x1, w.x2) - near) < 900 || Math.abs(Math.max(w.x1, w.x2) - near) < 900; if (end) { const t = (w.thickness || 100) / 2; inner.push(w.y1 - t, w.y1 + t); } }
    }
    // ydervæggens inderside
    const tExt = (ext[0].thickness || 300);
    inner.push(lo + tExt, hi - tExt);
    if (inner.length > 2) out.push({ side: S.side, level: 2, pts: uniq(inner) });
    out.push({ side: S.side, level: 3, pts: [Math.round(lo), Math.round(hi)] });
  }
  return out;
}

/** Hvor en væg begynder og slutter i planen, målt fra dens første punkt: ydervægge når ud om hjørnet, indervægge stopper ved ydervæggens inderside. */
export function vaegEnder(m, w, g = wallGeom(w), ydre = (m.walls || []).filter((q) => q.type !== "int")) {
  const t = (w.thickness || 300) / 2; if (w.type !== "int") return [-t, g.len + t];
  const ende = (x, y, ind) => { let bedst = -t; for (const q of m.walls || []) { if (q === w || q.type !== "int") continue; let h; try { h = wallGeom(q); } catch { continue; } if (Math.abs(h.ux * g.ux + h.uy * g.uy) > 0.2) continue; const d = (x - q.x1) * h.ux + (y - q.y1) * h.uy, T = (q.thickness || 100) / 2, s = ((x - q.x1) * h.nx + (y - q.y1) * h.ny) * Math.sign(h.nx * g.ux * ind + h.ny * g.uy * ind || 1); if (d > T + 60 && d < h.len - T - 60 && Math.abs(s) <= T + t + 5) bedst = Math.max(bedst, -s); }   // møder en anden indervæg: stop midt i den
    for (const q of ydre) { let h; try { h = wallGeom(q); } catch { continue; } if (Math.abs(h.ux * g.ux + h.uy * g.uy) > 0.2) continue;
    const d = (x - q.x1) * h.ux + (y - q.y1) * h.uy, T = (q.thickness || 300) / 2; if (d < -T || d > h.len + T) continue;
    const s = ((x - q.x1) * h.nx + (y - q.y1) * h.ny) * Math.sign(h.nx * g.ux * ind + h.ny * g.uy * ind || 1);   // hvor langt inde fra ydervæggens midte enden allerede ligger
    if (Math.abs(s) <= T + t + 5) bedst = Math.max(bedst, T - s); } return bedst; };
  return [ende(w.x1, w.y1, 1), g.len - ende(w.x2, w.y2, -1)];
}
/** Linjer, flueben og tekster for målkæderne i modelkoordinater (bruges af editor og tegningsark). */
export function dimGeometry(m, { gap = 450, first = 700 } = {}) {
  const ob = outerBox(m), lines = [], ticks = [], texts = [];
  for (const c of dimChains(m)) {
    const off = first + (c.level - 1) * gap;
    const at = c.side === "S" ? ob.minY - off : c.side === "N" ? ob.maxY + off : c.side === "W" ? ob.minX - off : ob.maxX + off;
    const P = (v) => (c.side === "S" || c.side === "N" ? [v, at] : [at, v]);
    lines.push([P(c.pts[0]), P(c.pts[c.pts.length - 1])]);
    for (const v of c.pts) ticks.push(P(v));
    for (let i = 1; i < c.pts.length; i++) {
      const len = c.pts[i] - c.pts[i - 1];
      if (len < 60) continue;
      const mid = P((c.pts[i] + c.pts[i - 1]) / 2);
      texts.push({ x: mid[0], y: mid[1], text: String(Math.round(len)), vertical: c.side === "W" || c.side === "E", side: c.side, len });
    }
  }
  return { lines, ticks, texts };
}

// ---------------- Snitlinjer ----------------
/** Snitlinjens to endepunkter i planen (ud over bygningen). sec = { axis: "x"|"y", frac }. */
export function sectionLine(m, sec = {}) {
  const b = bounds(m), ob = outerBox(m), f = Math.min(0.98, Math.max(0.02, sec.frac ?? 0.5)), ext = 1600;
  if ((sec.axis || "x") === "x") { const x = b.minX + b.w * f; return [[x, ob.minY - ext], [x, ob.maxY + ext]]; }
  const y = b.minY + b.d * f; return [[ob.minX - ext, y], [ob.maxX + ext, y]];
}

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const dk = (v, d = 1) => Number(v).toFixed(d).replace(".", ",");
const roomTint = (n = "") => (/bad|toilet|wc|bryggers|vask/i.test(n) ? "#e7f0f7" : /stue|køkken|koekken|alrum|spise|ophold|kontor/i.test(n) ? "#fbf4e4" : /gang|entr|hall|depot|teknik|walk/i.test(n) ? "#f3f3f1" : "#f6f3ee");

/**
 * Tegningsark (SVG) i målestok 1:100 på papir: vægge med konstruktionslag, døre med slag, vinduer, rum med navn og m²,
 * målkæder, snitlinjer, nordpil, målestok og titelfelt. width/height sættes i mm, så print i 100 % giver ægte 1:100.
 */
export function sheetSVG(m, { title = "Plantegning", project = "Jarvis-projekt", scale = 100, sections = [], date = new Date(), ark = false, mst = 50 } = {}) {   // mst: arkets målestok, så målene bliver læselige på papiret. ark: kun selve planen – titelfelt og lister ligger på tegningssættets ark
  if (!m.walls?.length) return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 40"><text x="4" y="20" font-size="6">Ingen vægge</text></svg>`;
  if (m.walls.some((w) => w.naht)) m = { ...m, walls: m.walls.map((w) => (w.naht ? { ...w, type: "ext" } : w)) };   // ydervæg over en lav fløj
  const ob = outerBox(m), k = ark && mst > 50 ? Math.max(mst / 64, Math.max(ob.w, ob.d) / 24000) : Math.max(1, Math.max(ob.w, ob.d) / (ark ? 24000 : 12000));
  const kg = ark && mst > 50 ? Math.max(0.82 * (mst / 100), k * 0.52) : Math.max(0.9, k);   // afstande: i 1:100 rykkes målkæderne sammen, mens skriften bliver større
  const fs = 190 * Math.max(0.9, k), lw = 12 * Math.max(0.9, ark && mst > 50 ? k * 0.8 : k);
  const Y = (y) => -y, P = (p) => `${p[0].toFixed(0)},${Y(p[1]).toFixed(0)}`;
  const parts = [];
  // Rum
  const rooms = detectRooms(m, 50);
  for (const r of rooms) if (r.poly) parts.push(`<polygon points="${forskyd(r.poly, 25).map(P).join(" ")}" fill="${roomTint(r.name)}"/>`); else parts.push(`<rect x="${(r.bbox.x0 - 25).toFixed(0)}" y="${Y(r.bbox.y1 + 25).toFixed(0)}" width="${(r.bbox.x1 - r.bbox.x0 + 50).toFixed(0)}" height="${(r.bbox.y1 - r.bbox.y0 + 50).toFixed(0)}" fill="${roomTint(r.name)}"/>`);
  if (m.detalje?.length) parts.push(detaljeSVG(m, { papir: true, maalestok: scale * Math.max(0.9, k), del: "flader" }));
  // Møbler og inventar
  if (m.items?.length) parts.push(`<g fill="none" stroke="#7a7f87">${synligeMoebler(m).map((t) => symbolSVG(t, { sw: lw * 0.75, cls: "sh-item" })).join("")}</g>`);
  // Tagetagen: linjerne, hvor der er 1,5 m til tagets yderside og 2,3 m under skråvæggen
  if (m._loft) parts.push(`<g class="hoejde15" stroke-width="${lw * 1.1}" stroke-dasharray="${lw * 10} ${lw * 4}">${hoejdekanter(tagetage(m)).map(([a, b, c]) => `<line x1="${a[0].toFixed(0)}" y1="${Y(a[1]).toFixed(0)}" x2="${b[0].toFixed(0)}" y2="${Y(b[1]).toFixed(0)}" stroke="${c}"/>`).join("")}</g>`);
  // Trappen nedefra: hullet i dækket, stiplet
  if (m.nedefra?.length) parts.push(`<g fill="none" stroke="#7a7f87" stroke-dasharray="${lw * 4} ${lw * 2.5}">${m.nedefra.map((t) => symbolSVG(t, { sw: lw * 0.75, cls: "sh-item" })).join("")}</g>`);
  // Vægge (massive stykker mellem åbninger). Først alle kanter, så alle flader: hvor to vægge mødes, forsvinder stregen mellem dem, som på en rigtig plan.
  // En indervæg stopper ved ydervæggens inderside, så den ikke går ind i isoleringen.
  const VS = [], ydre = m.walls.filter((w) => w.type !== "int");
  for (const w of m.walls) {
    let g; try { g = wallGeom(w); } catch { continue; }
    const t = (w.thickness || 300) / 2, pt = (d, o) => [w.x1 + g.ux * d + g.nx * o, w.y1 + g.uy * d + g.ny * o], [fra, til] = vaegEnder(m, w, g, ydre);
    const ops = [...(w.openings || [])].sort((a, b) => a.pos - b.pos);
    let cur = fra;
    const ge = gering(m, w), kS = ge?.[0] != null ? ge[0] * t : null, kE = ge?.[1] != null ? ge[1] * t : null;   // skrå hjørner i gering
    const seg = (a, b) => { if (b - a > 1) VS.push({ w, p: [pt(a === fra && kS != null ? -kS : a, t), pt(b === til && kE != null ? g.len + kE : b, t), pt(b === til && kE != null ? g.len - kE : b, -t), pt(a === fra && kS != null ? kS : a, -t)].map(P).join(" ") }); };
    for (const o of ops) { seg(cur, o.pos - o.width / 2); cur = o.pos + o.width / 2; }
    seg(cur, til);
  }
  VS.sort((a, b) => (a.w.type === "int" ? 0 : 1) - (b.w.type === "int" ? 0 : 1) || (a.w.phase === "ny" ? 1 : 0) - (b.w.phase === "ny" ? 1 : 0));
  for (const { w, p } of VS) parts.push(`<polygon points="${p}" fill="none" stroke="${w.phase === "ny" ? "#9b1c12" : "#1b1d21"}" stroke-width="${lw * (w.type === "int" ? 1.8 : 2.8)}" stroke-linejoin="miter"/>`);
  for (const { w, p } of VS) parts.push(`<polygon points="${p}" fill="${w.phase === "ny" ? "#d9483b" : m.build ? "#fff" : w.type === "int" ? "#6b6f76" : "#1b1d21"}"/>`);
  if (m.build) {
    const L = planLayers(m);
    for (const [a, b] of L.hatch) parts.push(`<line x1="${a[0].toFixed(0)}" y1="${Y(a[1]).toFixed(0)}" x2="${b[0].toFixed(0)}" y2="${Y(b[1]).toFixed(0)}" stroke="#b07a5a" stroke-width="${lw * 0.6}"/>`);
    for (const [a, b] of L.lines) parts.push(`<line x1="${a[0].toFixed(0)}" y1="${Y(a[1]).toFixed(0)}" x2="${b[0].toFixed(0)}" y2="${Y(b[1]).toFixed(0)}" stroke="#1b1d21" stroke-width="${lw * 0.55}"/>`);
    for (const z of L.zig) parts.push(`<polyline points="${z.map(P).join(" ")}" fill="none" stroke="#8a7a2a" stroke-width="${lw * 0.6}"/>`);
  }
  // Vægtypernes mærker (Y1, I1 …), når mindst én væg har sin egen type
  if ((m.walls || []).some((w) => w.vt)) for (const q of maerker(m)) parts.push(`<circle cx="${q.x.toFixed(0)}" cy="${Y(q.y).toFixed(0)}" r="${(fs * 0.85).toFixed(0)}" fill="#fff" stroke="#1d8a55" stroke-width="${lw}"/><text x="${q.x.toFixed(0)}" y="${(Y(q.y) + fs * 0.28).toFixed(0)}" text-anchor="middle" font-size="${(fs * 0.8).toFixed(0)}" font-weight="700" fill="#12603a">${q.kode}</text>`);
  // Åbninger: karme, vinduesglas og dørslag
  const L2 = plan2d(m);
  for (const g of L2.openings) parts.push(`<polyline points="${g.map(P).join(" ")}" fill="none" stroke="#1b1d21" stroke-width="${lw * 0.8}"/>`);
  for (const g of L2.windows) parts.push(`<polyline points="${g.map(P).join(" ")}" fill="none" stroke="#1f5f99" stroke-width="${lw * 0.9}"/>`);
  for (const g of L2.doors) parts.push(`<polyline points="${g.map(P).join(" ")}" fill="none" stroke="#1b1d21" stroke-width="${lw * 0.8}" ${g.length > 2 ? `stroke-dasharray="${lw * 3} ${lw * 2}"` : ""}/>`);
  // Rumtekster
  // Rumstempler: nummer, navn, areal og rumhøjde i en ramme
  const stempler = rooms.map((r, k) => {
    const lille = r.area < 4.5, tal = `${String(k + 1).padStart(2, "0")} · ${dk(r.area)} m²`, rh = m._loft ? "skråvæg" : `RH ${dk((m.wallHeight || 2600) / 1000, 2)}`, rb = Math.max(900, r.bbox.x1 - r.bbox.x0 - 80), bred = (L, f1, f2) => Math.max(String(r.name).length * f1 * 0.62, ...L.map((t) => t.length * f2 * 0.56)) + fs * 0.6;
    let f1 = lille ? fs * 0.8 : fs, f2 = fs * 0.7, L = [`${tal} · ${rh}`]; if (ark && bred(L, f1, f2) > rb) { L = [tal, rh]; while (bred(L, f1, f2) > rb && f1 > fs * 0.62) { f1 *= 0.94; f2 = Math.max(fs * 0.58, f2 * 0.96); if (f1 <= fs * 0.62) break; } }   // smalt rum: teksten på flere linjer
    const bw = bred(L, f1, f2), bh = f1 * 1.45 + L.length * f2 * 1.3 + fs * 0.12, y0 = Y(r.ly) - f1 * 1.05; return { r, L, f1, f2, bw, bh, x0: r.lx - bw / 2, y0 };
  });
  for (const { r, L, f1, f2, bw, bh, x0, y0 } of stempler) {
    parts.push(`<rect x="${x0.toFixed(0)}" y="${y0.toFixed(0)}" width="${bw.toFixed(0)}" height="${bh.toFixed(0)}" fill="#fff" fill-opacity=".82" stroke="#1b1d21" stroke-width="${(lw * 0.45).toFixed(1)}" rx="${(fs * 0.15).toFixed(0)}"/>`,
      `<text x="${r.lx.toFixed(0)}" y="${Y(r.ly).toFixed(0)}" text-anchor="middle" font-size="${f1.toFixed(0)}" font-weight="600" fill="#1b1d21">${esc(r.name)}</text>`,
      `<line x1="${(x0 + fs * 0.3).toFixed(0)}" y1="${(Y(r.ly) + f1 * 0.38).toFixed(0)}" x2="${(x0 + bw - fs * 0.3).toFixed(0)}" y2="${(Y(r.ly) + f1 * 0.38).toFixed(0)}" stroke="#1b1d21" stroke-width="${(lw * 0.3).toFixed(1)}"/>`,
      ...L.map((t, i) => `<text x="${r.lx.toFixed(0)}" y="${(Y(r.ly) + f1 * 0.4 + f2 * (1.05 + i * 1.25)).toFixed(0)}" text-anchor="middle" font-size="${f2.toFixed(0)}" fill="#333">${t}</text>`));
  }
  // Terrasse, sti og bede tæt på huset vises i stueplanet, klippet så målkæderne kan læses
  { const U = m._level ? { have: false } : udeplan(m); if (U.have) { const r = 700 * Math.max(0.9, k), cid = "ude" + Math.random().toString(36).slice(2, 7), G = [ob.minX - r, ob.minY - r, ob.maxX + r, ob.maxY + r]; parts.unshift(`<defs><clipPath id="${cid}"><rect x="${G[0].toFixed(0)}" y="${Y(G[3]).toFixed(0)}" width="${(G[2] - G[0]).toFixed(0)}" height="${(G[3] - G[1]).toFixed(0)}"/></clipPath></defs><g class="ude-plan" clip-path="url(#${cid})" opacity=".8">${sitePartsSVG(m, { Y, fs: fs * 0.8, stroke: lw * 0.6, tekst: false })}${r > 1000 ? U.bede.map((q) => bedSVG(q, Y, lw * 0.6)).join("") : ""}</g>`); } }
  // Målkæder
  const D = dimGeometry(m, { gap: 520 * kg, first: (kg < k ? 1120 : 800) * kg });
  for (const [a, b] of D.lines) parts.push(`<line x1="${a[0].toFixed(0)}" y1="${Y(a[1]).toFixed(0)}" x2="${b[0].toFixed(0)}" y2="${Y(b[1]).toFixed(0)}" stroke="#444" stroke-width="${lw * 0.6}"/>`);
  const tk = 90 * Math.max(0.9, k);
  for (const p of D.ticks) parts.push(`<line x1="${(p[0] - tk).toFixed(0)}" y1="${(Y(p[1]) + tk).toFixed(0)}" x2="${(p[0] + tk).toFixed(0)}" y2="${(Y(p[1]) - tk).toFixed(0)}" stroke="#222" stroke-width="${lw}"/>`);
  const snitEnder = sections.flatMap((sec) => { try { return sectionLine(m, sec); } catch { return []; } });
  for (const t of D.texts) {
    if (snitEnder.some((p) => Math.abs(p[0] - t.x) < fs * 2 && Math.abs(p[1] - t.y) < fs * 2)) { if (t.vertical) t.y += fs * 2.6; else t.x += fs * 2.6; }   // snittets bogstav må ikke dække målet
    const f2 = Math.min(fs * 0.62, Math.max(fs * (ark ? 0.5 : 0.35), t.len / 4.2));
    if (ark && String(t.text).length * f2 * 0.56 > t.len) { const n = f2 * 1.15; if (t.vertical) t.x += n; else t.y -= n; }   // smalt felt: målet sættes på den anden side af linjen
    parts.push(t.vertical
      ? `<text x="${(t.x - f2 * 0.35).toFixed(0)}" y="${Y(t.y).toFixed(0)}" font-size="${f2.toFixed(0)}" fill="#222" text-anchor="middle" transform="rotate(-90 ${(t.x - f2 * 0.35).toFixed(0)} ${Y(t.y).toFixed(0)})">${t.text}</text>`
      : `<text x="${t.x.toFixed(0)}" y="${(Y(t.y) - f2 * 0.35).toFixed(0)}" font-size="${f2.toFixed(0)}" fill="#222" text-anchor="middle">${t.text}</text>`);
  }
  // Skrå vægge måles langs væggen
  for (const q of skraaMaal(m, 520 * kg)) { const f2 = fs * 0.62; parts.push(`<line x1="${q.a[0].toFixed(0)}" y1="${Y(q.a[1]).toFixed(0)}" x2="${q.b[0].toFixed(0)}" y2="${Y(q.b[1]).toFixed(0)}" stroke="#444" stroke-width="${lw * 0.6}"/>${[q.a, q.b].map((p) => `<line x1="${(p[0] - tk).toFixed(0)}" y1="${(Y(p[1]) + tk).toFixed(0)}" x2="${(p[0] + tk).toFixed(0)}" y2="${(Y(p[1]) - tk).toFixed(0)}" stroke="#222" stroke-width="${lw}"/>`).join("")}<text x="${q.x.toFixed(0)}" y="${(Y(q.y) - f2 * 0.35).toFixed(0)}" font-size="${f2.toFixed(0)}" fill="#222" text-anchor="middle" transform="rotate(${-q.rot} ${q.x.toFixed(0)} ${Y(q.y).toFixed(0)})">${q.l}</text>`); }
  for (const q of bueTekster(m, 420 * kg)) parts.push(`<text x="${q.x.toFixed(0)}" y="${Y(q.y).toFixed(0)}" font-size="${(fs * 0.62).toFixed(0)}" fill="#222" text-anchor="middle" transform="rotate(${-q.rot} ${q.x.toFixed(0)} ${Y(q.y).toFixed(0)})">${q.t}</text>`);
  // Brugerens faste mållinjer
  for (const d of m.dims || []) {
    const L0 = Math.hypot(d.b[0] - d.a[0], d.b[1] - d.a[1]) || 1, nx = -(d.b[1] - d.a[1]) / L0, ny = (d.b[0] - d.a[0]) / L0, off = d.off ?? 600;
    const A = [d.a[0] + nx * off, d.a[1] + ny * off], B = [d.b[0] + nx * off, d.b[1] + ny * off], ang = (Math.atan2(d.b[1] - d.a[1], d.b[0] - d.a[0]) * 180) / Math.PI, rot = ((ang % 180) + 180) % 180 > 90 ? ang - 180 : ang;
    const mid = [(A[0] + B[0]) / 2 + nx * fs * 0.45, (A[1] + B[1]) / 2 + ny * fs * 0.45];
    parts.push(`<line x1="${A[0].toFixed(0)}" y1="${Y(A[1]).toFixed(0)}" x2="${B[0].toFixed(0)}" y2="${Y(B[1]).toFixed(0)}" stroke="#444" stroke-width="${lw * 0.6}"/>`,
      ...[[d.a, A], [d.b, B]].map(([p0, p1]) => `<line x1="${p0[0].toFixed(0)}" y1="${Y(p0[1]).toFixed(0)}" x2="${(p1[0] + nx * 120).toFixed(0)}" y2="${Y(p1[1] + ny * 120).toFixed(0)}" stroke="#666" stroke-width="${lw * 0.4}"/>`),
      ...[A, B].map((q) => `<line x1="${(q[0] - 90).toFixed(0)}" y1="${(Y(q[1]) + 90).toFixed(0)}" x2="${(q[0] + 90).toFixed(0)}" y2="${(Y(q[1]) - 90).toFixed(0)}" stroke="#222" stroke-width="${lw}"/>`),
      `<text x="${mid[0].toFixed(0)}" y="${Y(mid[1]).toFixed(0)}" font-size="${(fs * 0.62).toFixed(0)}" fill="#222" text-anchor="middle" transform="rotate(${(-rot).toFixed(1)} ${mid[0].toFixed(0)} ${Y(mid[1]).toFixed(0)})">${Math.round(L0)}</text>`);
  }
  // Modullinjer (akser) med bobler uden for målkæderne
  const AX = axesOf(m), axFar = ((kg < k ? 1120 : 800) + 520 * 3.2) * kg + (kg < k ? fs * 0.5 : 0), axR = fs * 0.85;
  const bub = (x, y, t) => `<circle cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" r="${axR.toFixed(0)}" fill="#fff" stroke="#556" stroke-width="${(lw * 0.7).toFixed(1)}"/><text x="${x.toFixed(0)}" y="${(y + fs * 0.33).toFixed(0)}" text-anchor="middle" font-size="${(fs * 0.85).toFixed(0)}" font-weight="700" fill="#334">${t}</text>`;
  for (const a of AX.xs) { const y0 = Y(ob.maxY + axFar), y1 = Y(ob.minY - axFar); parts.push(`<line x1="${a.v}" y1="${(y0 + axR).toFixed(0)}" x2="${a.v}" y2="${(y1 - axR).toFixed(0)}" stroke="#778" stroke-width="${(lw * 0.45).toFixed(1)}" stroke-dasharray="${lw * 16} ${lw * 4} ${lw * 3} ${lw * 4}" opacity=".7"/>` + bub(a.v, y0, a.label) + bub(a.v, y1, a.label)); }
  for (const a of AX.ys) { const x0 = ob.minX - axFar, x1 = ob.maxX + axFar; parts.push(`<line x1="${(x0 + axR).toFixed(0)}" y1="${Y(a.v)}" x2="${(x1 - axR).toFixed(0)}" y2="${Y(a.v)}" stroke="#778" stroke-width="${(lw * 0.45).toFixed(1)}" stroke-dasharray="${lw * 16} ${lw * 4} ${lw * 3} ${lw * 4}" opacity=".7"/>` + bub(x0, Y(a.v), a.label) + bub(x1, Y(a.v), a.label)); }
  // Dør- og vinduesmærker
  const OS = openingSchedule(m), tf = fs * 0.62;
  // Et dørmærke må ikke ligge oven på et rumstempel: så sættes det på den anden side af væggen eller lidt langs den
  const staar = stempler.map((q) => [q.x0, -(q.y0 + q.bh), q.x0 + q.bw, -q.y0]), dækker = (x, y) => staar.some((q) => x > q[0] - tf * 1.2 && x < q[2] + tf * 1.2 && y > q[1] - tf * 1.2 && y < q[3] + tf * 1.2);
  for (const t of OS.tags) {
    if (t.door && m.walls[t.i]?.type === "int" && dækker(t.x, t.y)) { const w = m.walls[t.i], g = wallGeom(w), o = w.openings[t.j], c = [w.x1 + g.ux * o.pos, w.y1 + g.uy * o.pos], d = [t.x - c[0], t.y - c[1]], l = o.width * 0.32; const P2 = [[c[0] - d[0], c[1] - d[1]], [t.x + g.ux * l, t.y + g.uy * l], [t.x - g.ux * l, t.y - g.uy * l], [c[0] - d[0] + g.ux * l, c[1] - d[1] + g.uy * l], [c[0] - d[0] - g.ux * l, c[1] - d[1] - g.uy * l], c].find((p) => !dækker(p[0], p[1])); if (P2) [t.x, t.y] = P2; }
    const col = t.ny ? "#b42318" : t.door ? "#8a5a00" : "#1f5f99";
    parts.push(t.door
      ? `<circle cx="${t.x.toFixed(0)}" cy="${Y(t.y).toFixed(0)}" r="${(tf * 1.05).toFixed(0)}" fill="#fff" stroke="${col}" stroke-width="${(lw * 0.6).toFixed(1)}"/><text x="${t.x.toFixed(0)}" y="${(Y(t.y) + tf * 0.36).toFixed(0)}" text-anchor="middle" font-size="${tf.toFixed(0)}" font-weight="700" fill="${col}">${t.code}</text>`
      : `<rect x="${(t.x - tf * 1.25).toFixed(0)}" y="${(Y(t.y) - tf * 0.8).toFixed(0)}" width="${(tf * 2.5).toFixed(0)}" height="${(tf * 1.6).toFixed(0)}" rx="${(tf * 0.25).toFixed(0)}" fill="#fff" stroke="${col}" stroke-width="${(lw * 0.6).toFixed(1)}"/><text x="${t.x.toFixed(0)}" y="${(Y(t.y) + tf * 0.36).toFixed(0)}" text-anchor="middle" font-size="${tf.toFixed(0)}" font-weight="700" fill="${col}">${t.code}</text>`);
  }
  // Det, brugeren selv har tegnet: noter, linjer og figurer i den stregtykkelse, der er valgt
  if (m.detalje?.length) parts.push(detaljeSVG(m, { papir: true, maalestok: scale * Math.max(0.9, k), del: "streger" }));
  // Snitlinjer
  const letters = ["A", "B", "C", "D"];
  sections.forEach((sec, i) => {
    const [a, b] = sectionLine(m, sec), L = letters[i] || "S";
    parts.push(`<line x1="${a[0].toFixed(0)}" y1="${Y(a[1]).toFixed(0)}" x2="${b[0].toFixed(0)}" y2="${Y(b[1]).toFixed(0)}" stroke="#c2410c" stroke-width="${lw}" stroke-dasharray="${lw * 14} ${lw * 4} ${lw * 2} ${lw * 4}"/>`);
    for (const p of [a, b]) parts.push(`<circle cx="${p[0].toFixed(0)}" cy="${Y(p[1]).toFixed(0)}" r="${(fs * 0.9).toFixed(0)}" fill="#fff" stroke="#c2410c" stroke-width="${lw * 1.2}"/><text x="${p[0].toFixed(0)}" y="${(Y(p[1]) + fs * 0.35).toFixed(0)}" text-anchor="middle" font-size="${fs.toFixed(0)}" font-weight="700" fill="#c2410c">${L}</text>`);
  });
  // Ramme, nordpil, målestok og titelfelt
  const rowH = fs * 0.95, schRows = ark ? 0 : Math.min(OS.schedule.length, 10), hasNy = !ark && (m.walls || []).some((w) => w.phase === "ny");
  const schH = schRows ? (schRows + 2.6) * rowH + (hasNy ? rowH * 1.6 : 0) : hasNy ? rowH * 2 : 0;
  const dB = m.detalje?.length ? synlige(m).map(detBoks) : [], ud = (v) => (dB.length ? Math.max(0, v) + 600 : 0),   /* plads til det, der er tegnet uden for huset */
    mL = Math.max(kg < k ? axFar + fs * 2 : 3800 * Math.max(0.9, k), ud(ob.minX - Math.min(...dB.map((b) => b.x0)))), mR = Math.max(kg < k ? axFar + fs * 4.5 : 3600 * Math.max(0.9, k), ud(Math.max(...dB.map((b) => b.x1)) - ob.maxX)), mT = Math.max(kg < k ? axFar + fs * 1.4 : 3600 * Math.max(0.9, k), ud(Math.max(...dB.map((b) => b.y1)) - ob.maxY)), mB0 = ark ? axFar + fs * (kg < k ? 4.1 : 4.6) : Math.max(4300 * Math.max(0.9, k), axFar + fs * 5.5), mB = mB0 + (schH ? schH + 400 : 0);
  const vx = ob.minX - mL, vy = -(ob.maxY + mT), vw = ob.w + mL + mR, vh = ob.d + mT + mB;
  const na = 450 * Math.max(0.9, k), nx = kg < k ? ob.maxX + mR - na * 1.2 : ob.maxX + mR * 0.55, ny = kg < k ? Y(ob.maxY + mT - na * 2.1) : Y(ob.maxY + mT * 0.45);
  const north = `<g transform="translate(${nx.toFixed(0)} ${ny.toFixed(0)})"><circle r="${na.toFixed(0)}" fill="none" stroke="#222" stroke-width="${lw}"/><path d="M0 ${(-na * 0.85).toFixed(0)} L${(na * 0.38).toFixed(0)} ${(na * 0.55).toFixed(0)} L0 ${(na * 0.25).toFixed(0)} L${(-na * 0.38).toFixed(0)} ${(na * 0.55).toFixed(0)} Z" fill="#222"/><text y="${(-na * 1.15).toFixed(0)}" text-anchor="middle" font-size="${fs.toFixed(0)}" font-weight="700">N</text></g>`;
  const sbY = Y(ob.minY - axFar - fs * 2.6), sb = [];
  for (let i = 0; i < 5; i++) sb.push(`<rect x="${(ob.minX + i * 1000).toFixed(0)}" y="${(sbY - 60).toFixed(0)}" width="1000" height="120" fill="${i % 2 ? "#fff" : "#222"}" stroke="#222" stroke-width="${lw * 0.6}"/>`);
  sb.push(`<text x="${ob.minX.toFixed(0)}" y="${(sbY + fs * 1.3).toFixed(0)}" font-size="${(fs * 0.7).toFixed(0)}">0</text><text x="${(ob.minX + 5000).toFixed(0)}" y="${(sbY + fs * 1.3).toFixed(0)}" font-size="${(fs * 0.7).toFixed(0)}" text-anchor="middle">5 m</text>`);
  const tbW = Math.min(vw * 0.46, 9000 * Math.max(0.9, k)), tbH = fs * 5.2, tbX = vx + vw - tbW - 200, tbY = vy + vh - tbH - 200;
  const net = rooms.reduce((s, r) => s + r.area, 0);
  // Revisionsliste over titelfeltet (de seneste seks)
  const revs = ark ? [] : (m.rev || []).slice(-6), rvH = fs * 0.95, rvY = tbY - (revs.length + 1) * rvH;
  const revSvg = !revs.length ? "" : `<g font-size="${(fs * 0.6).toFixed(0)}" fill="#222"><rect x="${tbX.toFixed(0)}" y="${rvY.toFixed(0)}" width="${tbW.toFixed(0)}" height="${((revs.length + 1) * rvH).toFixed(0)}" fill="#fff" stroke="#222" stroke-width="${(lw * 0.6).toFixed(1)}"/>${["Rev.", "Dato", "Ændring"].map((t, i) => `<text x="${(tbX + fs * [0.5, 2.2, 5.4][i]).toFixed(0)}" y="${(rvY + rvH * 0.72).toFixed(0)}" font-weight="700">${t}</text>`).join("")}${revs.map((r, i) => { const y = rvY + rvH * (i + 1.72); return `<line x1="${tbX.toFixed(0)}" y1="${(rvY + rvH * (i + 1)).toFixed(0)}" x2="${(tbX + tbW).toFixed(0)}" y2="${(rvY + rvH * (i + 1)).toFixed(0)}" stroke="#222" stroke-width="${(lw * 0.4).toFixed(1)}"/><text x="${(tbX + fs * 0.5).toFixed(0)}" y="${y.toFixed(0)}" font-weight="700">${esc(r.b)}</text><text x="${(tbX + fs * 2.2).toFixed(0)}" y="${y.toFixed(0)}">${esc(r.dato.split("-").reverse().join("."))}</text><text x="${(tbX + fs * 5.4).toFixed(0)}" y="${y.toFixed(0)}">${esc(String(r.tekst || "").slice(0, Math.max(12, Math.round((tbW / fs - 6) * 2.6))))}</text>`; }).join("")}</g>`;
  const tb = ark ? "" : `<g font-size="${(fs * 0.7).toFixed(0)}" fill="#222"><rect x="${tbX.toFixed(0)}" y="${tbY.toFixed(0)}" width="${tbW.toFixed(0)}" height="${tbH.toFixed(0)}" fill="#fff" stroke="#222" stroke-width="${lw}"/>
    <line x1="${tbX.toFixed(0)}" y1="${(tbY + tbH * 0.42).toFixed(0)}" x2="${(tbX + tbW).toFixed(0)}" y2="${(tbY + tbH * 0.42).toFixed(0)}" stroke="#222" stroke-width="${lw * 0.6}"/>
    <rect x="${tbX.toFixed(0)}" y="${tbY.toFixed(0)}" width="${(lw * 6).toFixed(0)}" height="${tbH.toFixed(0)}" fill="#D4AF37"/>
    <text x="${(tbX + fs * 0.9).toFixed(0)}" y="${(tbY + fs * 1.05).toFixed(0)}" font-size="${(fs * 1.05).toFixed(0)}" font-weight="700">${esc(title)}</text>
    <text x="${(tbX + fs * 0.9).toFixed(0)}" y="${(tbY + fs * 1.85).toFixed(0)}">${esc(project)}</text>
    <text x="${(tbX + fs * 0.9).toFixed(0)}" y="${(tbY + tbH * 0.42 + fs * 0.95).toFixed(0)}">Mål 1:${scale} · mm · ${date.toLocaleDateString("da-DK")}</text>
    <text x="${(tbX + fs * 0.9).toFixed(0)}" y="${(tbY + tbH * 0.42 + fs * 1.85).toFixed(0)}">Ydermål ${dk(ob.w / 1000, 2)} × ${dk(ob.d / 1000, 2)} m · bebygget ${dk((ob.w * ob.d) / 1e6)} m² · netto ${dk(net)} m²</text>
    <text x="${(tbX + fs * 0.9).toFixed(0)}" y="${(tbY + tbH * 0.42 + fs * 2.75).toFixed(0)}" fill="#666">Tegnet med Jarvis · kontrollér mål og konstruktion før udførelse</text></g>`;
  // Dør- og vinduesliste + signaturforklaring
  let sch = "";
  if (schH) {
    const sx = vx + 400, sy0 = sbY + fs * 2.4, cw = [fs * 2.2, fs * 3.4, fs * 5.6, fs * 3.2, fs * 2.4], tw = cw.reduce((a, b) => a + b, 0);
    let y = sy0;
    if (schRows) {
      sch += `<text x="${sx.toFixed(0)}" y="${(y + rowH * 0.7).toFixed(0)}" font-size="${(fs * 0.8).toFixed(0)}" font-weight="700" fill="#222">Dør- og vinduesliste</text>`; y += rowH;
      const row = (cells, bold, fill) => { let x = sx; sch += `<rect x="${sx.toFixed(0)}" y="${y.toFixed(0)}" width="${tw.toFixed(0)}" height="${rowH.toFixed(0)}" fill="${fill || "#fff"}" stroke="#222" stroke-width="${(lw * 0.4).toFixed(1)}"/>`; cells.forEach((c, i) => { sch += `<text x="${(x + fs * 0.25).toFixed(0)}" y="${(y + rowH * 0.7).toFixed(0)}" font-size="${(fs * 0.62).toFixed(0)}" ${bold ? 'font-weight="700"' : ""} fill="${c.col || "#222"}">${esc(c.t ?? c)}</text>`; x += cw[i]; }); y += rowH; };
      row(["Kode", "Type", "B × H (mm)", "Brystning", "Antal"], true, "#f1f1ee");
      for (const r of OS.schedule.slice(0, schRows)) row([{ t: r.code, col: r.ny === r.count ? "#b42318" : "#222" }, r.type, `${r.w} × ${r.h}`, r.type === "Dør" ? "–" : `${r.sill}`, `${r.count}${r.ny && r.ny < r.count ? ` (${r.ny} ny)` : r.ny ? " ny" : ""}`]);
    }
    if (hasNy) {
      y += rowH * 0.4; const sw = fs * 1.4, sh = fs * 0.55;
      sch += `<text x="${sx.toFixed(0)}" y="${(y + rowH * 0.7).toFixed(0)}" font-size="${(fs * 0.62).toFixed(0)}" font-weight="700" fill="#222">Signatur:</text>
        <rect x="${(sx + fs * 4).toFixed(0)}" y="${(y + rowH * 0.3).toFixed(0)}" width="${sw.toFixed(0)}" height="${sh.toFixed(0)}" fill="#1b1d21"/><text x="${(sx + fs * 4 + sw + fs * 0.3).toFixed(0)}" y="${(y + rowH * 0.7).toFixed(0)}" font-size="${(fs * 0.62).toFixed(0)}" fill="#222">Eksisterende</text>
        <rect x="${(sx + fs * 10.5).toFixed(0)}" y="${(y + rowH * 0.3).toFixed(0)}" width="${sw.toFixed(0)}" height="${sh.toFixed(0)}" fill="#d9483b" stroke="#9b1c12" stroke-width="${(lw * 0.4).toFixed(1)}"/><text x="${(sx + fs * 10.5 + sw + fs * 0.3).toFixed(0)}" y="${(y + rowH * 0.7).toFixed(0)}" font-size="${(fs * 0.62).toFixed(0)}" fill="#222">Ny (tilbygning)</text>`;
    }
  }
  const paperW = vw / scale, paperH = vh / scale;
  return `<svg xmlns="http://www.w3.org/2000/svg" class="cad-sheet-svg" width="${paperW.toFixed(1)}mm" height="${paperH.toFixed(1)}mm" viewBox="${vx.toFixed(0)} ${vy.toFixed(0)} ${vw.toFixed(0)} ${vh.toFixed(0)}" font-family="system-ui,-apple-system,Segoe UI,Helvetica,Arial,sans-serif" role="img" aria-label="${esc(title)}">
    <rect x="${vx.toFixed(0)}" y="${vy.toFixed(0)}" width="${vw.toFixed(0)}" height="${vh.toFixed(0)}" fill="#fff"/>
    ${ark ? "" : `<rect x="${(vx + 150).toFixed(0)}" y="${(vy + 150).toFixed(0)}" width="${(vw - 300).toFixed(0)}" height="${(vh - 300).toFixed(0)}" fill="none" stroke="#222" stroke-width="${lw * 1.2}"/>`}
    ${parts.join("")}${north}${sb.join("")}${sch}${tb}${revSvg}</svg>`;
}

// ---------------- Facader ----------------
import { facade, mesh3d } from "./cad.js";
import { buildRoof, extLoop, roofPlan } from "./roof3d.js";
const SIDE_NAME = { south: "syd", north: "nord", east: "øst", west: "vest" };

/**
 * Facadetegning som på et projekt: murværk med skifter, sokkel, terræn, vinduer med karm/ramme/glas og sålbænk,
 * døre, tag med tagsten/udhæng, tagrende og nedløb, koter og titel.
 */
export const facadeProSVG = (m, side, o) => medNoter(facadeRaa(m, side, o), m, "f:" + side);
function facadeRaa(m, side, { title, projekt = false, ren = false, nat = false } = {}) {   // nat: aften med lys i ruderne; projekt: uden koter, mål og titel – dem sætter projekttegning.js selv
  const m00 = m, pro = harPro(m) ? proOf(m) : null, fl = pro && flader(m); m = stacked(m); if (ren) projekt = true;   // ren: kun huset, til Design-fanen
  // Opstalt af 3D-modellen: hver ydervæg, gavl og tagflade projiceres ind på facadeplanet og tegnes bagfra og frem,
  // så en fløjs gavl står foran hovedhusets tag, og tage, der ligger bag, skjules. Virker for L-, T- og U-huse.
  const H = m.wallHeight || 2600, roof = m.roof || { type: "flat" }, oh = roof.overhang ?? 400;
  const t = (m.walls?.find((w) => w.type !== "int")?.thickness || 300) / 2, flat = !roof.type || roof.type === "flat";
  const b = bounds(m), Y = (z) => -z;
  const V = { south: { u: (x, y) => x - (b.minX - t), d: (x, y) => y, dir: [0, 1] }, north: { u: (x, y) => (b.maxX + t) - x, d: (x, y) => -y, dir: [0, -1] },
    east: { u: (x, y) => y - (b.minY - t), d: (x, y) => -x, dir: [-1, 0] }, west: { u: (x, y) => (b.maxY + t) - y, d: (x, y) => x, dir: [1, 0] } }[side];
  const W = side === "south" || side === "north" ? b.w + 2 * t : b.d + 2 * t;
  const id = "f" + Math.random().toString(36).slice(2, 7);
  const P = [], defs = [], items = [];
  const D = designOf(m), FC = facadeOf(m), CV = coverOf(m), frameC = rammeFarve(m), rende = pro ? detaljeFarve(m00, "rende") : "#9aa0a6", mønstre = new Map();
  const fyld = (F) => { if (F === FC) return wallFill; const k = F.navn + F.color + (F.joint || "") + (F.forbandt || ""); if (!mønstre.has(k)) { const q = `${id}z${mønstre.size}`; mønstre.set(k, q); defs.push(facadePattern(q, F)); } return `url(#${mønstre.get(k)})`; };
  const gavlFyld = pro ? fyldGavl() : null; function fyldGavl() { return () => fyld(gavlFlade(m00, side, fl)); }
  defs.push(facadePattern(`${id}b`, FC), coverPattern(`${id}t`, CV));
  const wallFill = `url(#${id}b)`, roofFill = flat ? (CV.pattern === "green" ? "#6b6f74" : "#3a3f47") : `url(#${id}t)`;
  const pts = (arr) => arr.map(([u, z]) => `${u.toFixed(0)},${Y(z).toFixed(0)}`).join(" ");
  const proj = (q) => [V.u(q[0], q[1]), q[2]], depth = (q) => V.d(q[0], q[1]);
  const areaOf = (ps) => Math.abs(ps.reduce((a, p, k) => { const n = ps[(k + 1) % ps.length]; return a + p[0] * n[1] - n[0] * p[1]; }, 0)) / 2;
  // Ydervæggene der vender mod beskueren (udad bestemt af husets omrids)
  const loop = extLoop(m), cx = (b.minX + b.maxX) / 2, cy = (b.minY + b.maxY) / 2;
  const inside = (x, y) => { if (!loop) return Math.hypot(x - cx, y - cy) < 1; let c = false; for (let k = 0, l = loop.length - 1; k < loop.length; l = k++) { const [xi, yi] = loop[k], [xj, yj] = loop[l]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };
  let minU = Infinity, maxU = -Infinity, top = H;
  const lysende = [], lamper = [];
  const axr = annexRects(m), extIdx = m00.walls?.map((w, i) => (w.type === "int" ? -1 : i)).filter((i) => i >= 0) || [];   // væggens nummer i den rigtige tegning (også når etagerne er stablet)
  for (const w of m.walls || []) {
    if (w.type === "int" && !w.facade) continue;
    let g; try { g = wallGeom(w); } catch { continue; }
    const mx = (w.x1 + w.x2) / 2, my = (w.y1 + w.y2) / 2;
    let sg = loop ? (inside(mx + g.nx * 60, my + g.ny * 60) ? -1 : 1) : Math.sign((mx - cx) * g.nx + (my - cy) * g.ny) || 1;
    // Husets facade over en udestue: "udad" er mod udestuen. Udestuens egne vægge er kun én etage høje.
    if (w.facade) { const r = axr.map((q) => [(q.x0 + q.x1) / 2, (q.y0 + q.y1) / 2]).sort((p, q) => Math.hypot(p[0] - mx, p[1] - my) - Math.hypot(q[0] - mx, q[1] - my))[0]; sg = r ? Math.sign((r[0] - mx) * g.nx + (r[1] - my) * g.ny) || 1 : sg; }
    const z0w = w.facade ? w.z0 || 0 : 0, z1w = w.facade ? z0w + (w.h || H) : w.h || H;
    const nx = g.nx * sg, ny = g.ny * sg;
    if (nx * V.dir[0] + ny * V.dir[1] > -0.5) continue; // vender ikke mod os
    const A = [w.x1 - g.ux * t + nx * t, w.y1 - g.uy * t + ny * t], B = [w.x2 + g.ux * t + nx * t, w.y2 + g.uy * t + ny * t];
    const ua = V.u(...A), ub = V.u(...B), u0 = Math.min(ua, ub), u1 = Math.max(ua, ub), dd = V.d(...A);
    minU = Math.min(minU, u0); maxU = Math.max(maxU, u1);
    items.push({ d: dd, draw: () => {
      for (let i = lysende.length - 1; i >= 0; i--) { const [x, z, a, h] = lysende[i]; if (x + a / 2 > u0 && x + a / 2 < u1 && z + h / 2 > z0w && z + h / 2 < z1w) lysende.splice(i, 1); }   // en fløj foran dækker ruden
      P.push(`<polygon points="${pts([[u0, z0w], [u0, z1w], [u1, z1w], [u1, z0w]])}" fill="${wallFill}" stroke="#1d1d1d" stroke-width="20"${w.phase === "ny" ? ' style="stroke:#c62828"' : ""}/>`);
      if (pro) { const Z = zoner(m00, side, z0w, z1w, fl); for (const z of Z) if (Z.length > 1 || z.F !== FC) P.push(`<polygon points="${pts([[u0, z.z0], [u0, z.z1], [u1, z.z1], [u1, z.z0]])}" fill="${fyld(z.F)}" stroke="#1d1d1d" stroke-width="${z.slags === "hoved" ? 12 : 14}"/>`); P.push(kanter2d(m00, u0, u1, z0w, z1w, pro)); }
      if (!w.facade) P.push(`<rect x="${(u0 - 20).toFixed(0)}" y="${Y(0)}" width="${(u1 - u0 + 40).toFixed(0)}" height="150" fill="${pro?.sokkel.farve || "#8c8e90"}" stroke="#1d1d1d" stroke-width="14"/>`);
      // Skyggen under tagudhænget
      if (u1 - u0 > 400) { const sk = Math.min(z1w - z0w - 200, Math.max(90, oh * 0.85)); P.push(`<rect class="skygge" x="${u0.toFixed(0)}" y="${Y(z1w).toFixed(0)}" width="${(u1 - u0).toFixed(0)}" height="${sk.toFixed(0)}" fill="#14181f" fill-opacity=".22"/>`); }
    } });
    const uOf0 = (o) => V.u(w.x1 + g.ux * o.pos, w.y1 + g.uy * o.pos), wi = w.facade ? -1 : m === m00 ? m.walls.indexOf(w) : extIdx[m.walls.indexOf(w)] ?? -1;
    for (const [oi, o] of (w.openings || []).entries()) {
      const c0 = [w.x1 + g.ux * o.pos, w.y1 + g.uy * o.pos], uc = V.u(...c0);
      const oo = { u: uc - o.width / 2, sill: o.sill || 0, w: o.width, h: o.height, type: o.type, style: o.style, key: wi >= 0 ? (o.floor ? `${wi}:${oi - w.openings.findIndex((q) => q.floor === o.floor)}:${o.floor}` : `${wi}:${oi}`) : null };
      if (pro) { const F = fl.sider[side], sam = w.openings.filter((q) => q !== o && (q.floor || 0) === (o.floor || 0)).map((q) => [uOf0(q) - q.width / 2, uOf0(q) + q.width / 2]), v = Math.max(-Infinity, ...sam.filter((q) => q[1] <= oo.u).map((q) => q[1])), h = Math.min(Infinity, ...sam.filter((q) => q[0] >= oo.u + oo.w).map((q) => q[0])), fri = [Number.isFinite(v) ? (oo.u - v) / 2 : oo.u - u0, Number.isFinite(h) ? (h - oo.u - oo.w) / 2 : u1 - oo.u - oo.w]; items.push({ d: dd - 4, draw: () => P.push(detaljer2d(m00, oo, F, fri, pro)) }); }
      items.push({ d: dd - 5, draw: () => drawOpening(oo) });
    }
    if (pro && !w.facade) { const U = vaegUdstyr(m00, w, side, g.len, pro), toU = (u) => V.u(w.x1 + g.ux * u, w.y1 + g.uy * u); if (U.length) { items.push({ d: dd - 3, draw: () => P.push(udstyr2d(U.filter((k) => k.lag === "bag"), toU, fyld)) }, { d: dd - 6, draw: () => P.push(udstyr2d(U.filter((k) => k.lag !== "bag"), toU, fyld)) }); for (const k of U) if (k.slags === "lampe") lamper.push([toU(k.u), k.z + k.h / 2]); } }
  }
  // Gavle, tagflader og tagrender fra 3D-modellen
  const mesh = mesh3d(m), tv = roofThickness(m).v, tR = tv || 260;   // tagets tykkelse ligger oven på spærenes underside
  const friT = (harSkraa(m) || mesh.roofFri) && mesh.marks?.facet?.length ? mesh.marks.facet : null;   // skrå huse: hele tagflader, ikke trekanterne de er bygget af
  for (const [g0, fis] of Object.entries(mesh.groups)) for (const fi of g0 === "roof" && friT ? friT.keys() : fis) {
    if (g0 !== "roof" && g0 !== "wall") continue;
    let q = g0 === "roof" && friT ? friT[fi].pts : mesh.faces[fi].v.map((k) => mesh.vertices[k]); q = q.filter((p, k) => q.findIndex((z) => z[0] === p[0] && z[1] === p[1] && z[2] === p[2]) === k);
    if (q.length < 3 || (g0 === "wall" && !q.some((p) => p[2] > H + 1))) continue;
    const pr = q.map(proj), dd = q.reduce((a, p) => a + depth(p), 0) / q.length;
    top = Math.max(top, ...q.map((p) => p[2] + (g0 === "roof" ? tv : 0)));
    if (g0 === "wall") { // gavl: samme mur som væggen under, uden streg ved remmen
      const pg = pr.map(([u, z]) => [u, z <= H + 1 ? z - 14 : z]);
      if (areaOf(pr) > 2e4) items.push({ d: dd - 2, draw: () => P.push(`<polygon points="${pts(pg)}" fill="${gavlFyld ? gavlFyld() : wallFill}" stroke="${gavlFyld ? gavlFyld() : wallFill}" stroke-width="2"/>`) }); continue; }
    if (areaOf(pr) > 2e4) {
      items.push({ d: dd, draw: () => {
        P.push(`<polygon points="${pts(pr.map(([u, z]) => [u, z + tv]))}" fill="${roofFill}" stroke="#1d1d1d" stroke-width="16"/>`);
        // tagrende langs tagfoden når den ligger parallelt med facaden
        const zMin = Math.min(...q.map((p) => p[2]));
        for (let k = 0; k < q.length; k++) {
          const a = q[k], c = q[(k + 1) % q.length], pa = pr[k], pc = pr[(k + 1) % q.length];
          if (Math.abs(a[2] - zMin) > 5 || Math.abs(c[2] - zMin) > 5 || Math.abs(pa[0] - pc[0]) < 300 || flat) continue;
          const g1 = Math.min(pa[0], pc[0]) - 40, g2 = Math.max(pa[0], pc[0]) + 40;
          if (tv) P.push(`<rect x="${(g1 + 40).toFixed(0)}" y="${Y(zMin + tv).toFixed(0)}" width="${(g2 - g1 - 80).toFixed(0)}" height="${tv.toFixed(0)}" fill="#f4f1ea" stroke="#1d1d1d" stroke-width="10"/>`);   // sternbræt
          P.push(`<rect x="${g1.toFixed(0)}" y="${Y(zMin + Math.max(40, tv - 60)).toFixed(0)}" width="${(g2 - g1).toFixed(0)}" height="140" rx="60" fill="${rende}" stroke="#1d1d1d" stroke-width="10"/>`);
          for (const u of [g1 + 160, g2 - 260]) P.push(`<rect x="${u.toFixed(0)}" y="${Y(zMin - 100).toFixed(0)}" width="100" height="${(zMin - 100 + 150).toFixed(0)}" fill="${rende}" stroke="#1d1d1d" stroke-width="8"/>`);
        }
      } });
    } else {
      // tagfladen ses fra kanten (gavlenden): tegn den som et skråt bånd med tykkelse og sternbræt – foran gavlen
      const ord = pr.map((p, k) => [p, q[k]]).sort((x, y) => x[0][1] - y[0][1]), lo = ord[0][0], hi = ord.at(-1)[0];
      if (Math.hypot(hi[0] - lo[0], hi[1] - lo[1]) < 200) continue;
      const dn = Math.min(...q.map(depth)) - 10;
      const taet = flat && (roof.overhang ?? 400) <= 60;   // facaden går helt op til en tynd kapsel
      if (taet) { const L0 = Math.min(lo[0], hi[0]), L1 = Math.max(lo[0], hi[0]), z = Math.max(lo[1], hi[1]); items.push({ d: dn, draw: () => P.push(`<rect x="${L0.toFixed(0)}" y="${Y(z + tR).toFixed(0)}" width="${(L1 - L0).toFixed(0)}" height="${(tR + 100).toFixed(0)}" fill="${wallFill}"/><path d="M${L0.toFixed(0)} ${Y(z - 100).toFixed(0)}V${Y(z + tR).toFixed(0)}M${L1.toFixed(0)} ${Y(z - 100).toFixed(0)}V${Y(z + tR).toFixed(0)}" stroke="#1d1d1d" stroke-width="20"/><rect class="kapsel" x="${(L0 - 30).toFixed(0)}" y="${Y(z + tR + 40).toFixed(0)}" width="${(L1 - L0 + 60).toFixed(0)}" height="90" fill="#3a3c3e" stroke="#1d1d1d" stroke-width="8"/>`) }); continue; }
      items.push({ d: dn, draw: () => P.push(`<polygon points="${pts([lo, hi, [hi[0], hi[1] + tR], [lo[0], lo[1] + tR]])}" fill="${roofFill}" stroke="#1d1d1d" stroke-width="16"/>`,
        `<line x1="${lo[0].toFixed(0)}" y1="${Y(lo[1] + 20).toFixed(0)}" x2="${hi[0].toFixed(0)}" y2="${Y(hi[1] + 20).toFixed(0)}" stroke="#f4f1ea" stroke-width="60"/>`) });
    }
  }
  // Gavle på lave fløje (de ligger under husets murkrone)
  { const rp = axr.some((r) => r.floej) && roofPlan(m), mk = {}; if (rp) buildRoof(m, rp, () => 0, () => {}, null, mk); for (const e of mk.gavl || []) { const pr = e.pts.map(proj); if (areaOf(pr) < 2e4) continue; const dd = e.pts.reduce((a, p) => a + depth(p), 0) / e.pts.length; const z0 = Math.min(...pr.map((p) => p[1])); items.push({ d: dd - 2, draw: () => P.push(`<polygon points="${pts(pr.map(([u, z]) => [u, z <= z0 + 1 ? z - 14 : z]))}" fill="${gavlFyld ? gavlFyld() : wallFill}" stroke="${gavlFyld ? gavlFyld() : wallFill}" stroke-width="2"/>`) }); } }
  if (!Number.isFinite(minU)) { minU = 0; maxU = W; }
  // Omgivelserne: træer på deres rigtige plads, terrasse, bede og en person til at vise størrelsen (kun når udearealerne er tegnet)
  const UD = projekt ? { have: false, traeer: [], dele: [], bede: [], haek: [] } : udeplan(m), luft = UD.have ? 4200 : 0;
  if (UD.have) {
    const midt = V.d(cx, cy), jord = -150, u4 = (e) => { const q = [V.u(e.x0, e.y0), V.u(e.x1, e.y1)]; return [Math.min(...q), Math.max(...q)]; }, d4 = (e) => Math.min(V.d(e.x0, e.y0), V.d(e.x1, e.y1));
    for (const q of UD.traeer) { const u = V.u(q.x, q.y), dd = V.d(q.x, q.y), bag = dd > midt; if (u < minU - luft || u > maxU + luft || (!bag && u > minU - q.d / 2 && u < maxU + q.d / 2)) continue; items.push({ d: bag ? 1e7 + dd : dd, draw: () => P.push(traeOpstalt(Math.round(u), q, jord, Y, { svag: bag })) }); }
    for (const e of UD.dele) if (e.type === "terrasse" && d4(e) < midt) { const [a, c] = u4(e); items.push({ d: d4(e), draw: () => P.push(`<rect class="ude-terrasse" x="${a.toFixed(0)}" y="${Y(-20)}" width="${(c - a).toFixed(0)}" height="130" fill="${e.color}" stroke="#1d1d1d" stroke-width="12"/>`) }); }
    for (const e of UD.bede) if (d4(e) < midt) { const [a, c] = u4(e); items.push({ d: d4(e), draw: () => { let s = ""; for (let u = a + 90, i = 0; u < c - 60; u += 150, i++) { const h = 230 + ((i * 97) % 5) * 55; s += `<path d="M${u.toFixed(0)} ${Y(jord)}q${-70} ${-h * 0.7} ${-50} ${-h}M${u.toFixed(0)} ${Y(jord)}q10 ${-h * 0.8} 0 ${-h * 1.1}M${u.toFixed(0)} ${Y(jord)}q70 ${-h * 0.6} 60 ${-h * 0.9}"/>`; } P.push(`<g class="ude-bed" fill="none" stroke="#5f7a45" stroke-width="16">${s}</g>`); } }); }
    { const u = maxU + 900, trae = UD.traeer.some((q) => Math.abs(V.u(q.x, q.y) - u) < 500 && V.d(q.x, q.y) < midt); items.push({ d: -1e7, draw: () => P.push(personSVG(Math.round(trae ? minU - 900 : u), jord, Y)) }); }
  }
  // Terræn
  const tu = projekt ? oh + 150 : 2000, TR = terraen(m), [zv, zh] = facadeTerraen(m, side, { minX: b.minX - t, maxX: b.maxX + t, minY: b.minY - t, maxY: b.maxY + t }), zt = (u) => zv + ((zh - zv) * u) / W;
  if (TR.maalt) P.push(`<polygon points="${pts([[minU, 0], [maxU, 0], [maxU, Math.min(0, zt(maxU))], [minU, Math.min(0, zt(minU))]])}" fill="#8c8e90" stroke="#1d1d1d" stroke-width="14"/>`);   // soklen føres ned til terrænet
  minU -= luft; maxU += luft;
  if (!TR.maalt) P.push(`<rect x="${minU - tu}" y="${Y(-150)}" width="${maxU - minU + 2 * tu}" height="${projekt ? 130 : 900}" fill="#e9e3d4"/><line x1="${minU - tu}" y1="${Y(-150)}" x2="${maxU + tu}" y2="${Y(-150)}" stroke="#5b4b33" stroke-width="22"/>`);
  minU += luft; maxU -= luft;
  // Bagfra og frem
  // Tagvinduer, kviste og gavlvinduer i tagetagen
  { const FARVE = { ramme: frameC, glas: "#bcd7ea", facade: wallFill, tag: roofFill, stern: frameC }; for (const f of tagflader(m00)) { if (f.n[0] * V.dir[0] + f.n[1] * V.dir[1] > -0.02) continue; const pr = f.pts.map(proj); if (areaOf(pr) < 1e4) continue; const dd = f.pts.reduce((a, p) => a + depth(p), 0) / f.pts.length; items.push({ d: dd - (f.gavl ? 60 : 400) - (f.art === "glas" ? 6 : f.art === "ramme" ? 4 : 0), draw: () => P.push(`<polygon points="${pts(pr)}" fill="${FARVE[f.art]}" stroke="#1d1d1d" stroke-width="${f.art === "glas" ? 9 : 14}"/>`) }); } }
  items.sort((x, y) => y.d - x.d).forEach((it) => it.draw());
  if (TR.maalt) { const a = minU - tu, c = maxU + tu, bd = Math.min(zt(a), zt(c), -150) - (projekt ? 130 : 750); P.push(`<polygon points="${pts([[a, zt(a)], [c, zt(c)], [c, bd], [a, bd]])}" fill="#e9e3d4"/><line x1="${a.toFixed(0)}" y1="${Y(zt(a)).toFixed(0)}" x2="${c.toFixed(0)}" y2="${Y(zt(c)).toFixed(0)}" stroke="#5b4b33" stroke-width="22"/>`); }
  if (flat && !mesh.groups.roof?.length) P.push(`<rect x="${minU - 300}" y="${Y(H + 400)}" width="${maxU - minU + 600}" height="400" fill="${roofFill}" stroke="#1d1d1d" stroke-width="18"/>`);
  // Aften: mørke over det hele, varmt lys i ruderne og kegler fra lamperne
  if (nat) { const x0 = minU - oh - 400, b2 = maxU - minU + 2 * oh + 800; defs.push(`<radialGradient id="${id}l"><stop offset="0" stop-color="#ffe2a0" stop-opacity=".95"/><stop offset="1" stop-color="#ffc766" stop-opacity="0"/></radialGradient>`); P.push(`<rect x="${x0}" y="${Y(top + 500)}" width="${b2}" height="${top + 900}" fill="#0d1838" opacity=".68" class="nat"/>`, ...lysende.map(([x, z, w, h]) => `<rect x="${x.toFixed(0)}" y="${Y(z + h).toFixed(0)}" width="${Math.max(0, w).toFixed(0)}" height="${Math.max(0, h).toFixed(0)}" fill="#ffd98a" opacity=".85"/>`), ...lamper.map(([u, z]) => `<ellipse cx="${u.toFixed(0)}" cy="${Y(z).toFixed(0)}" rx="520" ry="1050" fill="url(#${id}l)"/>`)); }
  // Koter
  const kx = maxU + oh + 900 + luft, kotes = [[Math.round(zh), "Terræn"], [0, "Gulv"], [H, "Rem"], ...(top > H + 50 ? [[top, flat ? "Tag" : "Kip"]] : [])];
  if (!projekt) for (const [kz, label] of kotes) {
    const yy = Y(kz);
    P.push(`<path d="M${kx - 70} ${yy - 105} L${kx + 70} ${yy - 105} L${kx} ${yy} Z" fill="${kz === 0 ? "#111" : "#fff"}" stroke="#111" stroke-width="8"/><line x1="${kx - 160}" y1="${yy}" x2="${kx + 700}" y2="${yy}" stroke="#111" stroke-width="6"/><text x="${kx + 140}" y="${kz < 0 ? yy + 190 : yy - 40}" font-size="170" fill="#111">${label} ${kz >= 0 ? "+" : ""}${(kz / 1000).toFixed(2).replace(".", ",")}</text>`);
  }
  // Mål under facaden
  const Wt = maxU - minU;
  if (!projekt) P.push(`<line x1="${minU}" y1="${Y(-700)}" x2="${maxU}" y2="${Y(-700)}" stroke="#333" stroke-width="8"/>${[minU, maxU].map((u) => `<line x1="${u - 60}" y1="${Y(-700) + 60}" x2="${u + 60}" y2="${Y(-700) - 60}" stroke="#333" stroke-width="12"/>`).join("")}<text x="${(minU + maxU) / 2}" y="${Y(-700) + 220}" font-size="190" text-anchor="middle" fill="#111">${(Wt / 1000).toFixed(2).replace(".", ",")} m</text>`);
  const minX = ren ? minU - oh - 300 : minU - oh - 1200 - luft, maxX = ren ? maxU + oh + 300 : kx + 1600, maxZ = ren ? top + 350 : Math.max(top + 1100, ...UD.traeer.map((q) => q.h + 300)), minZ = ren ? -330 : Math.min(-1300, Math.min(zv, zh) - 900);
  return `<svg xmlns="http://www.w3.org/2000/svg" class="cad-facade" data-top="${top.toFixed(0)}" data-u="${minU.toFixed(0)},${maxU.toFixed(0)}" viewBox="${minX} ${-maxZ} ${maxX - minX} ${maxZ - minZ}" font-family="system-ui,-apple-system,Segoe UI,Helvetica,Arial,sans-serif" role="img" aria-label="Facade ${SIDE_NAME[side]}">
    <defs>${defs.join("")}</defs><rect x="${minX}" y="${-maxZ}" width="${maxX - minX}" height="${maxZ - minZ}" fill="#fff"/>${P.join("")}
    ${projekt ? "" : `<text x="${minX + 200}" y="${-maxZ + 280}" font-size="210" font-weight="700" fill="#111">${esc(title || `Facade mod ${SIDE_NAME[side]}`)}</text>`}</svg>`;

  function drawOpening(o) {
    const X = (u) => u;

    const x = X(o.u), z0 = o.sill, w = o.w, h = o.h, fr = 70; if (o.key) P.push(`<g data-op="${o.key}">`);
    P.push(`<rect x="${x.toFixed(0)}" y="${Y(z0 + h).toFixed(0)}" width="${w}" height="${h}" fill="${frameC}" stroke="#1d1d1d" stroke-width="16"/>`);
    const glass = (gx, gz, gw, gh) => lysende.push([gx, gz, gw, gh]) && P.push(`<rect x="${gx.toFixed(0)}" y="${Y(gz + gh).toFixed(0)}" width="${Math.max(0, gw).toFixed(0)}" height="${Math.max(0, gh).toFixed(0)}" fill="#bcd7ea" stroke="#1d1d1d" stroke-width="9"/>`,
      `<path d="M${(gx + gw * 0.15).toFixed(0)} ${Y(gz + gh - 150).toFixed(0)} L${(gx + gw * 0.45).toFixed(0)} ${Y(gz + gh - 450).toFixed(0)}" stroke="#fff" stroke-width="14" opacity=".7"/>`);
    if (o.type === "door") {
      const ds = DOORS[o.style || D.door] || DOORS.glas, leaves = ds.leaves || 1, lw2 = (w - 2 * fr) / leaves, leafC = ds.glass > 0.6 ? frameC : pro?.farver.doer || "#5a4632";
      for (let i = 0; i < leaves; i++) {
        const lx = x + fr + i * lw2;
        P.push(`<rect x="${lx.toFixed(0)}" y="${Y(z0 + h - fr).toFixed(0)}" width="${lw2.toFixed(0)}" height="${h - fr}" fill="${leafC}" stroke="#1d1d1d" stroke-width="10"/>`);
        if (ds.panels) for (let k = 1; k < 5; k++) P.push(`<line x1="${lx.toFixed(0)}" y1="${Y(z0 + (h - fr) * k / 5).toFixed(0)}" x2="${(lx + lw2).toFixed(0)}" y2="${Y(z0 + (h - fr) * k / 5).toFixed(0)}" stroke="#1d1d1d" stroke-width="8"/>`);
        if (ds.glass > 0) { const gh = (h - fr) * ds.glass, inset = ds.glass > 0.6 ? 90 : 160; glass(lx + inset, z0 + h - fr - gh - (ds.glass > 0.6 ? 60 : 200), lw2 - 2 * inset, gh); }
      }
      if (ds.slide) P.push(`<path d="M${(x + w * 0.3).toFixed(0)} ${Y(z0 + 1100)} h${(w * 0.4).toFixed(0)} m-90 -60 l90 60 l-90 60" fill="none" stroke="#1d1d1d" stroke-width="12"/>`);
      else if (!ds.panels) P.push(`<rect x="${(x + w - fr - 140).toFixed(0)}" y="${Y(z0 + 1050).toFixed(0)}" width="30" height="160" fill="#ddd" stroke="#333" stroke-width="6"/>`);
    } else {
      const st = o.style || D.window.style, ws = WINDOWS[st] || WINDOWS.fag2, panes = windowPanes(st, x, z0, w, h, fr, 50);
      for (const p of panes) glass(p.x, p.z, p.w, p.h);
      if (ws.bars) for (const p of panes) P.push(`<line x1="${(p.x + p.w / 2).toFixed(0)}" y1="${Y(p.z).toFixed(0)}" x2="${(p.x + p.w / 2).toFixed(0)}" y2="${Y(p.z + p.h).toFixed(0)}" stroke="${frameC}" stroke-width="26"/>`);
      if (ws.opening === "top") P.push(`<path d="M${(x + fr).toFixed(0)} ${Y(z0 + fr).toFixed(0)} L${(x + w / 2).toFixed(0)} ${Y(z0 + h - fr).toFixed(0)} L${(x + w - fr).toFixed(0)} ${Y(z0 + fr).toFixed(0)}" fill="none" stroke="#1d1d1d" stroke-width="6" stroke-dasharray="40 30"/>`);
      else if (ws.opening === "side") for (const p of panes.filter((q, i) => i % Math.max(1, ws.rows) === ws.rows - 1 || ws.rows === 1)) P.push(((v) => `<path d="M${(v ? p.x + p.w : p.x).toFixed(0)} ${Y(p.z + p.h).toFixed(0)} L${(v ? p.x : p.x + p.w).toFixed(0)} ${Y(p.z + p.h / 2).toFixed(0)} L${(v ? p.x + p.w : p.x).toFixed(0)} ${Y(p.z).toFixed(0)}" fill="none" stroke="#1d1d1d" stroke-width="5" stroke-dasharray="40 30" opacity=".55"/>`)(p.x + p.w / 2 < x + w / 2 - 5));
      P.push(`<rect x="${(x - 40).toFixed(0)}" y="${Y(z0).toFixed(0)}" width="${w + 80}" height="45" fill="#6d7075" stroke="#1d1d1d" stroke-width="8"/>`);
    }
    // Skyggen fra murfalsen: øverst og i venstre side
    P.push(`<path class="skygge" d="M${x.toFixed(0)} ${Y(z0).toFixed(0)}V${Y(z0 + h).toFixed(0)}H${(x + w).toFixed(0)}V${Y(z0 + h - 95).toFixed(0)}H${(x + 70).toFixed(0)}V${Y(z0).toFixed(0)}Z" fill="#14181f" fill-opacity=".28"/>`);
    if (o.key) P.push("</g>");
    }
}

// ---------------- Situationsplan 1:200 ----------------
const segDist = (p, a, b) => {
  const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2));
  const f = [a[0] + t * dx, a[1] + t * dy]; return { d: Math.hypot(p[0] - f[0], p[1] - f[1]), f };
};
const polyArea = (p) => Math.abs(p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0)) / 2;

/** Husets ydre hjørner (ydervæggenes yderside) – til afstand til skel. */
export function outerCorners(m) {
  const out = [];
  for (const w of (m.walls || []).filter((x) => x.type !== "int")) {
    let g; try { g = wallGeom(w); } catch { continue; }
    const t = (w.thickness || 300) / 2;
    for (const [x, y] of [[w.x1, w.y1], [w.x2, w.y2]]) for (const s of [-1, 1]) out.push([x + g.nx * t * s - g.ux * t, y + g.ny * t * s - g.uy * t], [x + g.nx * t * s + g.ux * t, y + g.ny * t * s + g.uy * t]);
  }
  return out;
}

/** Korteste afstand fra huset til hver skel-linje (mm), sorteret. Ren funktion. */
export function skelDistances(m) {
  const g = m.site?.grundPts; if (!g?.length || !m.walls?.length) return [];
  const pts = outerCorners(m);
  return g.map((a, i) => { const b = g[(i + 1) % g.length]; let best = null; for (const p of pts) { const r = segDist(p, a, b); if (!best || r.d < best.d) best = { ...r, p }; } return { i, ...best }; })
    .sort((x, y) => x.d - y.d);
}

/** Situationsplan: grund, hus (eksisterende sort, tilbygning rød), udhuse, afstande til skel, nordpil og arealer. */
export function sitePlanSVG(m, { title = "Situationsplan", project = "Jarvis-projekt", date = new Date() } = {}) {
  if (!m.walls?.length) return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 40"><text x="4" y="20" font-size="6">Ingen vægge</text></svg>`;
  const g = m.site?.grundPts || [], ud = m.site?.udhuse || [], ob = outerBox(m), kl = m.site?.kloak, U = udeplan(m);
  const all = [...g, ...ud.flatMap((u) => u.pts), ...siteParts(m).flatMap((e) => [[e.x0, e.y0], [e.x1, e.y1]]), [ob.minX, ob.minY], [ob.maxX, ob.maxY], ...(U.have ? [[U.ramme.x0, U.ramme.y0], [U.ramme.x1, U.ramme.y1]] : []), ...(kl?.ledninger || []).flatMap((l) => l.pts), ...(kl?.broende || []).map((b) => [b.x, b.y])];
  const minX = Math.min(...all.map((p) => p[0])), maxX = Math.max(...all.map((p) => p[0])), minY = Math.min(...all.map((p) => p[1])), maxY = Math.max(...all.map((p) => p[1]));
  const k = Math.max(1, Math.max(maxX - minX, maxY - minY) / 30000), fs = 480 * k, lw = 25 * k, pad = 3500 * k, tbH = (U.have ? 13 : 9) * fs;
  const Y = (y) => -y, P = (p) => `${p[0].toFixed(0)},${Y(p[1]).toFixed(0)}`;
  const parts = [];
  if (g.length) parts.push(`<polygon points="${g.map(P).join(" ")}" fill="#f2f7ee" stroke="#c0392b" stroke-width="${lw * 1.6}" stroke-dasharray="${lw * 14} ${lw * 6}"/>`);
  if (U.have) {
    if (!g.length) parts.push(`<rect class="ude-ramme" x="${U.ramme.x0}" y="${Y(U.ramme.y1)}" width="${U.ramme.x1 - U.ramme.x0}" height="${U.ramme.y1 - U.ramme.y0}" fill="#eef4e6" stroke="none"/>`);
    parts.push(U.haek.map(([a, b]) => `<line class="ude-haek" x1="${a[0].toFixed(0)}" y1="${Y(a[1]).toFixed(0)}" x2="${b[0].toFixed(0)}" y2="${Y(b[1]).toFixed(0)}" stroke="#6f8f4c" stroke-width="600" stroke-opacity=".75"/><line x1="${a[0].toFixed(0)}" y1="${Y(a[1]).toFixed(0)}" x2="${b[0].toFixed(0)}" y2="${Y(b[1]).toFixed(0)}" stroke="#46602f" stroke-width="600" stroke-dasharray="60 240" stroke-opacity=".5"/>`).join(""));
    parts.push(U.bede.map((b) => bedSVG(b, Y, lw)).join(""));
  }
  for (const u of ud) {
    const c = [u.pts.reduce((s, p) => s + p[0], 0) / u.pts.length, u.pts.reduce((s, p) => s + p[1], 0) / u.pts.length];
    parts.push(`<polygon points="${u.pts.map(P).join(" ")}" fill="#e2dfda" stroke="#555" stroke-width="${lw}"/><text x="${c[0].toFixed(0)}" y="${Y(c[1]).toFixed(0)}" font-size="${fs * 0.8}" text-anchor="middle" fill="#444">${String(u.type).replace(/[<&>]/g, "")}</text>`);
  }
  parts.push(`<g color="#444">${sitePartsSVG(m, { Y, fs: fs * 0.75, stroke: lw })}</g>`);   // terrasse og indkørsel
  if (U.have) {
    parts.push(U.dele.map((e) => moebelSVG(e, Y, lw)).join(""));
    // Huset set oppefra: skygge på jorden og tagflader, der er lyse mod solen og mørke væk fra den
    try { const ms = stacked(m), me = mesh3d(ms), F = (me.groups.roof || []).map((i) => me.faces[i].v.map((k) => me.vertices[k])), kip = Math.max(...F.flat().map((p) => p[2])), H0 = m.wallHeight || 2600, sk = (p) => [p[0] + p[2] * 0.42, p[1] + p[2] * 0.42]; void kip; void H0;
      parts.push(`<g class="skygge" opacity=".24">${F.map((f) => `<polygon points="${f.map(sk).map(P).join(" ")}" fill="#1c2430"/>`).join("")}</g>`, F.map((f) => { let n = [0, 0, 0]; f.forEach((p, i) => { const q = f[(i + 1) % f.length]; n[0] += (p[1] - q[1]) * (p[2] + q[2]); n[1] += (p[2] - q[2]) * (p[0] + q[0]); n[2] += (p[0] - q[0]) * (p[1] + q[1]); }); const l = Math.hypot(...n) || 1; if (n[2] < 0) n = n.map((v) => -v); const lys = Math.max(0, (-n[0] * 0.55 - n[1] * 0.55 + n[2] * 0.63) / l), c = Math.round(150 + 95 * Math.min(1, lys)); return `<polygon class="ude-tag" points="${f.map(P).join(" ")}" fill="rgb(${c},${c - 2},${c - 6})" stroke="#1d2026" stroke-width="${lw}" stroke-linejoin="round"/>`; }).join("")); } catch {}
  }
  // Kloak (fra kloaktegningen i byggesagsarkivet)
  if (kl) {
    const ST = { spildevand: ["#8a5a2b", ""], regnvand: ["#1f6fb2", `${lw * 10} ${lw * 6}`], faelles: ["#6b3fa0", ""], draen: ["#2e8b57", `${lw * 3} ${lw * 5}`] };
    for (const l of kl.ledninger || []) { const [c, dash] = ST[l.type] || ST.spildevand; parts.push(`<polyline points="${l.pts.map(P).join(" ")}" fill="none" stroke="${c}" stroke-width="${lw * 2.2}" stroke-linejoin="round"${dash ? ` stroke-dasharray="${dash}"` : ""}/>`); }
    for (const b of kl.broende || []) parts.push(`<circle cx="${b.x}" cy="${Y(b.y)}" r="${lw * 9}" fill="#fff" stroke="#333" stroke-width="${lw * 1.4}"/>${b.type === "faskine" ? `<rect x="${b.x - lw * 18}" y="${Y(b.y) - lw * 12}" width="${lw * 36}" height="${lw * 24}" fill="none" stroke="#1f6fb2" stroke-width="${lw}"/>` : ""}`);
    if (kl.stik) parts.push(`<path d="M${kl.stik.x - lw * 10} ${Y(kl.stik.y) - lw * 10}L${kl.stik.x + lw * 10} ${Y(kl.stik.y) + lw * 10}M${kl.stik.x + lw * 10} ${Y(kl.stik.y) - lw * 10}L${kl.stik.x - lw * 10} ${Y(kl.stik.y) + lw * 10}" stroke="#333" stroke-width="${lw * 1.6}"/>`);
  }
  for (const w of m.walls.filter((x) => x.type !== "int")) parts.push(`<line x1="${w.x1}" y1="${Y(w.y1)}" x2="${w.x2}" y2="${Y(w.y2)}" stroke="${w.phase === "ny" ? "#d0352b" : "#1d2026"}" stroke-width="${U.have ? lw : w.thickness || 300}"${U.have ? ` stroke-dasharray="${lw * 8} ${lw * 5}"` : ""} stroke-linecap="square"/>`);
  if (U.have) parts.push(U.traeer.map((q) => traeSVG(q, Y, lw)).join(""), (U.doere || []).filter((d) => d.slags === "hoved").slice(0, 1).map((d) => { const [nx, ny] = { s: [0, -1], n: [0, 1], e: [1, 0], w: [-1, 0] }[d.side], a = fs * 0.55, X0 = d.x + nx * fs * 0.4, Y0 = Y(d.y + ny * fs * 0.4), tx = -ny, ty = nx; return `<path d="M${X0} ${Y0}L${X0 + nx * a + tx * a * 0.55} ${Y0 - ny * a - ty * a * 0.55}L${X0 + nx * a - tx * a * 0.55} ${Y0 - ny * a + ty * a * 0.55}Z" fill="#d0352b"/>`; }).join(""));
  const ctr = [(ob.minX + ob.maxX) / 2, (ob.minY + ob.maxY) / 2];
  parts.push(`<text x="${ctr[0].toFixed(0)}" y="${(Y(ctr[1]) + fs * 0.35).toFixed(0)}" font-size="${fs}" text-anchor="middle" fill="#fff" font-weight="700" paint-order="stroke" stroke="#1d2026" stroke-width="${lw * 3}">${m.annex ? "Hus + tilbygning" : String(m.meta?.objekt?.navn || "Hus").replace(/[<&>]/g, "")}</text>`);
  // Afstande til de tre nærmeste skel
  const dist = skelDistances(m).slice(0, 3);
  for (const d of dist) {
    const lille = m.meta?.objekt?.slags === "ude" && m.meta.objekt.type !== "anneks", bad = d.d < 2500 && !lille, col = bad ? "#d0352b" : "#1f6fb2", mid = [(d.p[0] + d.f[0]) / 2, (d.p[1] + d.f[1]) / 2];
    parts.push(`<line x1="${d.p[0].toFixed(0)}" y1="${Y(d.p[1]).toFixed(0)}" x2="${d.f[0].toFixed(0)}" y2="${Y(d.f[1]).toFixed(0)}" stroke="${col}" stroke-width="${lw}" marker-start="url(#sa)" marker-end="url(#sa)"/>`);
    parts.push(`<text x="${mid[0].toFixed(0)}" y="${(Y(mid[1]) - fs * 0.3).toFixed(0)}" font-size="${fs * 0.85}" text-anchor="middle" fill="${col}" font-weight="700" paint-order="stroke" stroke="#fff" stroke-width="${lw * 4}">${(d.d / 1000).toFixed(1).replace(".", ",")} m${bad ? " (< 2,5)" : ""}</text>`);
  }
  // Nordpil: lokale koordinater er drejet theta i forhold til UTM-nord
  const th = m.site?.frame?.theta || 0, na = 900 * k, nx = maxX + pad * 0.5, ny = maxY + pad * 0.1;
  const north = `<g transform="translate(${nx.toFixed(0)} ${Y(ny).toFixed(0)}) rotate(${((th * 180) / Math.PI).toFixed(1)})"><circle r="${na}" fill="none" stroke="#222" stroke-width="${lw}"/><path d="M0 ${-na * 0.85} L${na * 0.38} ${na * 0.55} L0 ${na * 0.25} L${-na * 0.38} ${na * 0.55} Z" fill="#222"/><text y="${-na * 1.15}" text-anchor="middle" font-size="${fs}" font-weight="700">N</text></g>`;
  const vb = { x: minX - pad, y: Y(maxY) - pad, w: maxX - minX + pad * 2.4, h: maxY - minY + pad * 2 + tbH };
  const grundA = g.length >= 3 ? polyArea(g) / 1e6 : m.site?.grund || null;
  const husA = ob.w * ob.d / 1e6, udA = ud.reduce((s, u) => s + polyArea(u.pts) / 1e6, 0);
  const tx = vb.x + pad * 0.5, ty = vb.y + vb.h - tbH + pad * 0.2, dk = (n, d = 1) => Number(n).toFixed(d).replace(".", ",");
  const lines = [`${title} · 1:200`, project, m.site?.adresse || "", `Grund ${grundA ? dk(grundA, 0) + " m²" : "ukendt"} · bebygget ca. ${dk(husA + udA, 0)} m²${grundA ? ` · ${dk(((husA + udA) / grundA) * 100)} %` : ""}`,
    kl ? `Kloak (fra byggesagsarkivet): brun = spildevand, blå stiplet = regnvand, ○ = brønd, × = stik${kl.note ? " – " + kl.note : ""}` : "",
    U.have && !g.length ? "Haven er vist i et antaget udsnit – hent adressen for at få det rigtige skel" : "",
    dist.length ? `Mindste afstand til skel: ${dk(dist[0].d / 1000)} m ${m.meta?.objekt?.slags === "ude" ? "(BR18: nærmere skel end 2,5 m er der særlige krav til højde og længde)" : "(BR18: min. 2,5 m – ellers særlige krav til højde og facader)"}` : "Skel ukendt – hent huset via Ejendomsmappen", `Dato ${date.toLocaleDateString("da-DK")}`].filter(Boolean);
  const tb = `<g font-family="Inter, Arial, sans-serif">${lines.map((t, i) => `<text x="${tx.toFixed(0)}" y="${(ty + fs * (1.3 + i * 1.35)).toFixed(0)}" font-size="${fs * (i ? 0.85 : 1.1)}" font-weight="${i ? 400 : 700}" fill="#222">${t.replace(/[<&>]/g, "")}</text>`).join("")}</g>`;
  // Målestok som streg (holder også, når arket skaleres) og signaturer med de rigtige materialer
  const sx = tx, sy = ty - fs * 0.55, b5 = 5000, streg = `<g class="maalstok" font-size="${fs * 0.7}" fill="#222" text-anchor="middle">${[0, 1, 2, 3].map((i) => `<rect x="${(sx + (i * b5) / 2).toFixed(0)}" y="${(sy - fs * 0.25).toFixed(0)}" width="${b5 / 2}" height="${(fs * 0.25).toFixed(0)}" fill="${i % 2 ? "#fff" : "#222"}" stroke="#222" stroke-width="${lw * 0.7}"/>`).join("")}${[0, 5, 10].map((v) => `<text x="${(sx + v * 1000).toFixed(0)}" y="${(sy - fs * 0.5).toFixed(0)}">${v}${v === 10 ? " m" : ""}</text>`).join("")}</g>`;
  let sign = "";
  if (U.have) {
    const lx = vb.x + vb.w * 0.6, sw = fs * 1.7, sh = fs * 0.85, R = [], tekst = (s) => String(s).replace(/[<&>]/g, "");
    U.dele.forEach((e, i) => { const M = UDEMAT[e.mat], pid = `sig${i}`; R.push([(x, y) => `${M ? `<defs>${udePattern(pid, e.mat)}</defs>` : ""}<rect x="${x}" y="${y}" width="${sw}" height="${sh}" fill="${M ? `url(#${pid})` : "#ddd"}" stroke="#333" stroke-width="${lw * 0.6}"/>`, `${e.navn}${M ? `, ${M.navn.toLowerCase()}` : ""} · ${dk(e.areal)} m²`]); });
    if (U.bede.length) R.push([(x, y) => bedSVG({ x0: x, x1: x + sw, y0: -(y + sh), y1: -y }, Y, lw), "Bed med stauder"]);
    if (U.haek.length) R.push([(x, y) => `<rect x="${x}" y="${y + sh * 0.2}" width="${sw}" height="${sh * 0.6}" fill="#6f8f4c"/>`, "Hæk"]);
    if (U.traeer.length) R.push([(x, y) => `<circle cx="${x + sw / 2}" cy="${y + sh / 2}" r="${sh * 0.55}" fill="#9db985" stroke="#5f7a45" stroke-width="${lw}"/><circle cx="${x + sw / 2}" cy="${y + sh / 2}" r="${sh * 0.1}" fill="#6b4a32"/>`, `${U.traeer.length} ${U.traeer.length === 1 ? "træ" : "træer"}: ${[...new Set(U.traeer.map((q) => q.navn.toLowerCase()))].join(", ")}`]);
    R.push([(x, y) => `<path d="M${x + sw * 0.35} ${y + sh}L${x + sw * 0.65} ${y + sh}L${x + sw / 2} ${y + sh * 0.2}Z" fill="#d0352b"/>`, "Hovedindgang"]);
    sign = `<g class="signaturer" fill="#222"><text x="${lx.toFixed(0)}" y="${(ty + fs * 1.3).toFixed(0)}" font-size="${fs * 1.1}" font-weight="700">Signaturer</text>${R.map(([f, t], i) => { const y = Math.round(ty + fs * (1.9 + i * 1.35)); return `${f(Math.round(lx), y)}<text x="${(lx + sw + fs * 0.5).toFixed(0)}" y="${(y + sh * 0.8).toFixed(0)}" font-size="${fs * 0.85}">${tekst(t)}</text>`; }).join("")}</g>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" class="cad-sheet-svg" viewBox="${vb.x.toFixed(0)} ${vb.y.toFixed(0)} ${vb.w.toFixed(0)} ${vb.h.toFixed(0)}" width="${(vb.w / 200).toFixed(0)}mm" height="${(vb.h / 200).toFixed(0)}mm" font-family="Inter, Arial, sans-serif">
    <defs><marker id="sa" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="5" markerHeight="5" orient="auto"><circle cx="5" cy="5" r="3" fill="currentColor"/></marker></defs>
    <rect x="${vb.x}" y="${vb.y}" width="${vb.w}" height="${vb.h}" fill="#fff"/>${parts.join("")}${north}${streg}${sign}${tb}</svg>`;
}
