// Plantegning som et rigtigt tegningsark: rum med navn og areal (fundet ud fra væggene), målkæder på alle facader
// (åbninger, indervægge, samlet mål), snitlinjer, nordpil, målestok og titelfelt – til skærm og print i 1:100.
// Rene funktioner (testes i node). Mål i mm, y opad.
import { bounds, plan2d, wallGeom } from "./cad.js";
import { planLayers } from "./cad-build.js";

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
    rooms.push({ area: Math.round(area * 10) / 10, x: toX(f.sx / f.n), y: toY(f.sy / f.n), cells: f.n, val: grid[k],
      bbox: { x0: toX(f.bx0), y0: toY(f.by0), x1: toX(f.bx1), y1: toY(f.by1) }, _at: (x, y) => { const i = Math.floor((x - minX) / c), j = Math.floor((y - minY) / c); return i >= 0 && j >= 0 && i < nx && j < ny && grid[j * nx + i] === grid[k]; } });
  }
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
export function sheetSVG(m, { title = "Plantegning", project = "Jarvis-projekt", scale = 100, sections = [], date = new Date() } = {}) {
  if (!m.walls?.length) return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 40"><text x="4" y="20" font-size="6">Ingen vægge</text></svg>`;
  const ob = outerBox(m), k = Math.max(1, Math.max(ob.w, ob.d) / 12000);
  const fs = 190 * Math.max(0.9, k), lw = 12 * Math.max(0.9, k);
  const Y = (y) => -y, P = (p) => `${p[0].toFixed(0)},${Y(p[1]).toFixed(0)}`;
  const parts = [];
  // Rum
  const rooms = detectRooms(m, 50);
  for (const r of rooms) parts.push(`<rect x="${(r.bbox.x0 - 25).toFixed(0)}" y="${Y(r.bbox.y1 + 25).toFixed(0)}" width="${(r.bbox.x1 - r.bbox.x0 + 50).toFixed(0)}" height="${(r.bbox.y1 - r.bbox.y0 + 50).toFixed(0)}" fill="${roomTint(r.name)}"/>`);
  // Vægge (massive stykker mellem åbninger)
  for (const w of m.walls) {
    let g; try { g = wallGeom(w); } catch { continue; }
    const t = (w.thickness || 300) / 2, pt = (d, o) => [w.x1 + g.ux * d + g.nx * o, w.y1 + g.uy * d + g.ny * o];
    const ops = [...(w.openings || [])].sort((a, b) => a.pos - b.pos);
    let cur = -t;
    const seg = (a, b) => { if (b - a > 1) parts.push(`<polygon points="${[pt(a, t), pt(b, t), pt(b, -t), pt(a, -t)].map(P).join(" ")}" fill="${m.build ? "#fff" : w.type === "int" ? "#6b6f76" : "#1b1d21"}" stroke="#1b1d21" stroke-width="${lw * (w.type === "int" ? 0.9 : 1.4)}"/>`); };
    for (const o of ops) { seg(cur, o.pos - o.width / 2); cur = o.pos + o.width / 2; }
    seg(cur, g.len + t);
  }
  if (m.build) {
    const L = planLayers(m);
    for (const [a, b] of L.hatch) parts.push(`<line x1="${a[0].toFixed(0)}" y1="${Y(a[1]).toFixed(0)}" x2="${b[0].toFixed(0)}" y2="${Y(b[1]).toFixed(0)}" stroke="#b07a5a" stroke-width="${lw * 0.6}"/>`);
    for (const [a, b] of L.lines) parts.push(`<line x1="${a[0].toFixed(0)}" y1="${Y(a[1]).toFixed(0)}" x2="${b[0].toFixed(0)}" y2="${Y(b[1]).toFixed(0)}" stroke="#1b1d21" stroke-width="${lw * 0.55}"/>`);
    for (const z of L.zig) parts.push(`<polyline points="${z.map(P).join(" ")}" fill="none" stroke="#8a7a2a" stroke-width="${lw * 0.6}"/>`);
  }
  // Åbninger: karme, vinduesglas og dørslag
  const L2 = plan2d(m);
  for (const g of L2.openings) parts.push(`<polyline points="${g.map(P).join(" ")}" fill="none" stroke="#1b1d21" stroke-width="${lw * 0.8}"/>`);
  for (const g of L2.windows) parts.push(`<polyline points="${g.map(P).join(" ")}" fill="none" stroke="#1f5f99" stroke-width="${lw * 0.9}"/>`);
  for (const g of L2.doors) parts.push(`<polyline points="${g.map(P).join(" ")}" fill="none" stroke="#1b1d21" stroke-width="${lw * 0.8}" ${g.length > 2 ? `stroke-dasharray="${lw * 3} ${lw * 2}"` : ""}/>`);
  // Rumtekster
  for (const r of rooms) {
    const small = r.area < 4.5;
    parts.push(`<text x="${r.lx.toFixed(0)}" y="${Y(r.ly).toFixed(0)}" text-anchor="middle" font-size="${(small ? fs * 0.8 : fs).toFixed(0)}" font-weight="600" fill="#1b1d21">${esc(r.name)}</text>`,
      `<text x="${r.lx.toFixed(0)}" y="${(Y(r.ly) + fs * 1.15).toFixed(0)}" text-anchor="middle" font-size="${(fs * 0.78).toFixed(0)}" fill="#555">${dk(r.area)} m²</text>`);
  }
  // Målkæder
  const D = dimGeometry(m, { gap: 520 * Math.max(0.9, k), first: 800 * Math.max(0.9, k) });
  for (const [a, b] of D.lines) parts.push(`<line x1="${a[0].toFixed(0)}" y1="${Y(a[1]).toFixed(0)}" x2="${b[0].toFixed(0)}" y2="${Y(b[1]).toFixed(0)}" stroke="#444" stroke-width="${lw * 0.6}"/>`);
  const tk = 90 * Math.max(0.9, k);
  for (const p of D.ticks) parts.push(`<line x1="${(p[0] - tk).toFixed(0)}" y1="${(Y(p[1]) + tk).toFixed(0)}" x2="${(p[0] + tk).toFixed(0)}" y2="${(Y(p[1]) - tk).toFixed(0)}" stroke="#222" stroke-width="${lw}"/>`);
  for (const t of D.texts) {
    const f2 = Math.min(fs * 0.62, Math.max(fs * 0.35, t.len / 4.2));
    parts.push(t.vertical
      ? `<text x="${(t.x - f2 * 0.35).toFixed(0)}" y="${Y(t.y).toFixed(0)}" font-size="${f2.toFixed(0)}" fill="#222" text-anchor="middle" transform="rotate(-90 ${(t.x - f2 * 0.35).toFixed(0)} ${Y(t.y).toFixed(0)})">${t.text}</text>`
      : `<text x="${t.x.toFixed(0)}" y="${(Y(t.y) - f2 * 0.35).toFixed(0)}" font-size="${f2.toFixed(0)}" fill="#222" text-anchor="middle">${t.text}</text>`);
  }
  // Snitlinjer
  const letters = ["A", "B", "C", "D"];
  sections.forEach((sec, i) => {
    const [a, b] = sectionLine(m, sec), L = letters[i] || "S";
    parts.push(`<line x1="${a[0].toFixed(0)}" y1="${Y(a[1]).toFixed(0)}" x2="${b[0].toFixed(0)}" y2="${Y(b[1]).toFixed(0)}" stroke="#c2410c" stroke-width="${lw}" stroke-dasharray="${lw * 14} ${lw * 4} ${lw * 2} ${lw * 4}"/>`);
    for (const p of [a, b]) parts.push(`<circle cx="${p[0].toFixed(0)}" cy="${Y(p[1]).toFixed(0)}" r="${(fs * 0.9).toFixed(0)}" fill="#fff" stroke="#c2410c" stroke-width="${lw * 1.2}"/><text x="${p[0].toFixed(0)}" y="${(Y(p[1]) + fs * 0.35).toFixed(0)}" text-anchor="middle" font-size="${fs.toFixed(0)}" font-weight="700" fill="#c2410c">${L}</text>`);
  });
  // Ramme, nordpil, målestok og titelfelt
  const mL = 3400 * Math.max(0.9, k), mR = 3000 * Math.max(0.9, k), mT = 3000 * Math.max(0.9, k), mB = 4300 * Math.max(0.9, k);
  const vx = ob.minX - mL, vy = -(ob.maxY + mT), vw = ob.w + mL + mR, vh = ob.d + mT + mB;
  const na = 450 * Math.max(0.9, k), nx = ob.maxX + mR * 0.55, ny = Y(ob.maxY + mT * 0.45);
  const north = `<g transform="translate(${nx.toFixed(0)} ${ny.toFixed(0)})"><circle r="${na.toFixed(0)}" fill="none" stroke="#222" stroke-width="${lw}"/><path d="M0 ${(-na * 0.85).toFixed(0)} L${(na * 0.38).toFixed(0)} ${(na * 0.55).toFixed(0)} L0 ${(na * 0.25).toFixed(0)} L${(-na * 0.38).toFixed(0)} ${(na * 0.55).toFixed(0)} Z" fill="#222"/><text y="${(-na * 1.15).toFixed(0)}" text-anchor="middle" font-size="${fs.toFixed(0)}" font-weight="700">N</text></g>`;
  const sbY = Y(ob.minY - mB * 0.55), sb = [];
  for (let i = 0; i < 5; i++) sb.push(`<rect x="${(ob.minX + i * 1000).toFixed(0)}" y="${(sbY - 60).toFixed(0)}" width="1000" height="120" fill="${i % 2 ? "#fff" : "#222"}" stroke="#222" stroke-width="${lw * 0.6}"/>`);
  sb.push(`<text x="${ob.minX.toFixed(0)}" y="${(sbY + fs * 1.3).toFixed(0)}" font-size="${(fs * 0.7).toFixed(0)}">0</text><text x="${(ob.minX + 5000).toFixed(0)}" y="${(sbY + fs * 1.3).toFixed(0)}" font-size="${(fs * 0.7).toFixed(0)}" text-anchor="middle">5 m</text>`);
  const tbW = Math.min(vw * 0.46, 9000 * Math.max(0.9, k)), tbH = fs * 5.2, tbX = vx + vw - tbW - 200, tbY = vy + vh - tbH - 200;
  const net = rooms.reduce((s, r) => s + r.area, 0);
  const tb = `<g font-size="${(fs * 0.7).toFixed(0)}" fill="#222"><rect x="${tbX.toFixed(0)}" y="${tbY.toFixed(0)}" width="${tbW.toFixed(0)}" height="${tbH.toFixed(0)}" fill="#fff" stroke="#222" stroke-width="${lw}"/>
    <line x1="${tbX.toFixed(0)}" y1="${(tbY + tbH * 0.42).toFixed(0)}" x2="${(tbX + tbW).toFixed(0)}" y2="${(tbY + tbH * 0.42).toFixed(0)}" stroke="#222" stroke-width="${lw * 0.6}"/>
    <rect x="${tbX.toFixed(0)}" y="${tbY.toFixed(0)}" width="${(lw * 6).toFixed(0)}" height="${tbH.toFixed(0)}" fill="#D4AF37"/>
    <text x="${(tbX + fs * 0.9).toFixed(0)}" y="${(tbY + fs * 1.05).toFixed(0)}" font-size="${(fs * 1.05).toFixed(0)}" font-weight="700">${esc(title)}</text>
    <text x="${(tbX + fs * 0.9).toFixed(0)}" y="${(tbY + fs * 1.85).toFixed(0)}">${esc(project)}</text>
    <text x="${(tbX + fs * 0.9).toFixed(0)}" y="${(tbY + tbH * 0.42 + fs * 0.95).toFixed(0)}">Mål 1:${scale} · mm · ${date.toLocaleDateString("da-DK")}</text>
    <text x="${(tbX + fs * 0.9).toFixed(0)}" y="${(tbY + tbH * 0.42 + fs * 1.85).toFixed(0)}">Ydermål ${dk(ob.w / 1000, 2)} × ${dk(ob.d / 1000, 2)} m · bebygget ${dk((ob.w * ob.d) / 1e6)} m² · netto ${dk(net)} m²</text>
    <text x="${(tbX + fs * 0.9).toFixed(0)}" y="${(tbY + tbH * 0.42 + fs * 2.75).toFixed(0)}" fill="#666">Tegnet med Jarvis · kontrollér mål og konstruktion før udførelse</text></g>`;
  const paperW = vw / scale, paperH = vh / scale;
  return `<svg xmlns="http://www.w3.org/2000/svg" class="cad-sheet-svg" width="${paperW.toFixed(1)}mm" height="${paperH.toFixed(1)}mm" viewBox="${vx.toFixed(0)} ${vy.toFixed(0)} ${vw.toFixed(0)} ${vh.toFixed(0)}" font-family="system-ui,-apple-system,Segoe UI,Helvetica,Arial,sans-serif" role="img" aria-label="${esc(title)}">
    <rect x="${vx.toFixed(0)}" y="${vy.toFixed(0)}" width="${vw.toFixed(0)}" height="${vh.toFixed(0)}" fill="#fff"/>
    <rect x="${(vx + 150).toFixed(0)}" y="${(vy + 150).toFixed(0)}" width="${(vw - 300).toFixed(0)}" height="${(vh - 300).toFixed(0)}" fill="none" stroke="#222" stroke-width="${lw * 1.2}"/>
    ${parts.join("")}${north}${sb.join("")}${tb}</svg>`;
}
