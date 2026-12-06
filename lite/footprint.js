// Bygningsomrids (UTM32 fra kortet eller tegnet på luftfoto) → retvinklet grundplan i mm til CAD. Rene funktioner.
// Huset drejes, så den længste facade ligger vandret; alle bygninger på grunden bruger samme transformation.

const r100 = (v) => Math.round(v / 100) * 100;

/** Transformation fra UTM (m) til lokale mm og tilbage. theta = husets hovedretning (rad). */
export function frameOf(ring) {
  let best = 0, theta = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L > best) { best = L; theta = Math.atan2(b[1] - a[1], b[0] - a[0]); }
  }
  while (theta > Math.PI / 4) theta -= Math.PI / 2;
  while (theta <= -Math.PI / 4) theta += Math.PI / 2;
  const cx = ring.reduce((s, p) => s + p[0], 0) / ring.length, cy = ring.reduce((s, p) => s + p[1], 0) / ring.length;
  const c = Math.cos(-theta), s = Math.sin(-theta);
  const fwd = ([x, y]) => { const dx = x - cx, dy = y - cy; return [(dx * c - dy * s) * 1000, (dx * s + dy * c) * 1000]; };
  const back = ([u, v]) => { const x = u / 1000, y = v / 1000, c2 = Math.cos(theta), s2 = Math.sin(theta); return [cx + x * c2 - y * s2, cy + x * s2 + y * c2]; };
  return { theta, cx, cy, fwd, back, deg: Math.round((theta * 180) / Math.PI * 10) / 10 };
}

const area = (p) => Math.abs(p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0)) / 2;
const signed = (p) => p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0) / 2;

/**
 * Gør et (lokalt, mm) omrids retvinklet: hver kant bliver vandret eller lodret, små hak (< minEdge) fjernes, hjørner snappes til 100 mm.
 * Returnerer punkter mod uret. Falder tilbage til det omskrevne rektangel, hvis formen ikke kan rettes.
 */
export function orthogonalize(pts0, minEdge = 700) {
  let pts = pts0.slice();
  if (pts.length > 2 && pts[0][0] === pts.at(-1)[0] && pts[0][1] === pts.at(-1)[1]) pts.pop();
  const bboxRect = () => { const xs = pts0.map((p) => p[0]), ys = pts0.map((p) => p[1]); const x0 = r100(Math.min(...xs)), x1 = r100(Math.max(...xs)), y0 = r100(Math.min(...ys)), y1 = r100(Math.max(...ys)); return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]; };
  if (pts.length < 4) return bboxRect();
  // Kanter som H (y = konstant) eller V (x = konstant) med længde-vægtet position
  let edges = pts.map((a, i) => { const b = pts[(i + 1) % pts.length], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy);
    return Math.abs(dx) >= Math.abs(dy) ? { k: "H", c: (a[1] + b[1]) / 2, L } : { k: "V", c: (a[0] + b[0]) / 2, L }; }).filter((e) => e.L > 1);
  const mergeSame = () => {
    let changed = true;
    while (changed && edges.length > 1) {
      changed = false;
      for (let i = 0; i < edges.length; i++) {
        const a = edges[i], j = (i + 1) % edges.length, b = edges[j];
        if (a.k === b.k && i !== j) { const L = a.L + b.L; edges[i] = { k: a.k, c: (a.c * a.L + b.c * b.L) / L, L }; edges.splice(j, 1); changed = true; break; }
      }
    }
  };
  const verts = () => edges.map((e, i) => { const n = edges[(i + 1) % edges.length]; return e.k === "H" ? [n.c, e.c] : [e.c, n.c]; });
  const lens = () => { const v = verts(); return edges.map((_, i) => { const a = v[(i - 1 + v.length) % v.length], b = v[i]; return Math.hypot(b[0] - a[0], b[1] - a[1]); }); };
  mergeSame();
  for (let guard = 0; guard < 50 && edges.length > 4; guard++) {
    const L = lens(); let i = L.indexOf(Math.min(...L));
    if (L[i] >= minEdge) break;
    edges.splice(i, 1); mergeSame();
  }
  if (edges.length < 4 || edges.length % 2) return bboxRect();
  let out = verts().map(([x, y]) => [r100(x), r100(y)]);
  out = out.filter((p, i) => { const q = out[(i + 1) % out.length]; return p[0] !== q[0] || p[1] !== q[1]; });
  if (out.length < 4 || area(out) < area(bboxRect()) * 0.4) return bboxRect();
  if (signed(out) < 0) out.reverse();
  return out;
}

/** Flyt en retvinklet polygon (mod uret) d mm indad – fra ydermål til vægmidte. */
export function insetRect(pts, d) {
  const n = pts.length, out = [];
  // Kant i fra pts[i] til pts[i+1]; mod uret ⇒ indad = venstre normal
  const line = (i) => { const a = pts[i], b = pts[(i + 1) % n]; return a[1] === b[1] ? { k: "H", c: a[1] + Math.sign(b[0] - a[0]) * d } : { k: "V", c: a[0] - Math.sign(b[1] - a[1]) * d }; };
  for (let i = 0; i < n; i++) { const p = line((i - 1 + n) % n), q = line(i); out.push(p.k === "H" ? [q.c, p.c] : [p.c, q.c]); }
  return out;
}

const inside = (x, y, p) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const [xi, yi] = p[i], [xj, yj] = p[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };

/** Del en retvinklet polygon i rektangler: det største først (hovedhuset), derefter fløjene. */
export function rectangles(pts) {
  const xs = [...new Set(pts.map((p) => p[0]))].sort((a, b) => a - b), ys = [...new Set(pts.map((p) => p[1]))].sort((a, b) => a - b);
  const W = xs.length - 1, H = ys.length - 1, cell = Array.from({ length: H }, (_, j) => Array.from({ length: W }, (_, i) => inside((xs[i] + xs[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2, pts)));
  const out = [];
  for (let guard = 0; guard < 12; guard++) {
    let best = null;
    for (let j0 = 0; j0 < H; j0++) for (let i0 = 0; i0 < W; i0++) for (let j1 = j0; j1 < H; j1++) for (let i1 = i0; i1 < W; i1++) {
      let ok = true;
      for (let j = j0; j <= j1 && ok; j++) for (let i = i0; i <= i1 && ok; i++) ok = cell[j][i];
      if (!ok) break;
      const a = (xs[i1 + 1] - xs[i0]) * (ys[j1 + 1] - ys[j0]);
      if (!best || a > best.a) best = { a, i0, i1, j0, j1 };
    }
    if (!best) break;
    for (let j = best.j0; j <= best.j1; j++) for (let i = best.i0; i <= best.i1; i++) cell[j][i] = false;
    out.push({ x0: xs[best.i0], x1: xs[best.i1 + 1], y0: ys[best.j0], y1: ys[best.j1 + 1] });
  }
  return out;
}

/** Ydervægge (vægmidte) fra en retvinklet polygon. */
export function wallsFromPolygon(pts, thickness) {
  return pts.map((a, i) => { const b = pts[(i + 1) % pts.length]; return { x1: a[0], y1: a[1], x2: b[0], y2: b[1], thickness, type: "ext", openings: [] }; });
}

/** Skalér og flyt en hel model (vægge, åbninger, tekster, inventar), så dens bounds bliver rektanglet r. */
export function fitModel(m, r, b) {
  const sx = (r.x1 - r.x0) / (b.w || 1), sy = (r.y1 - r.y0) / (b.d || 1);
  const X = (x) => r.x0 + (x - b.minX) * sx, Y = (y) => r.y0 + (y - b.minY) * sy;
  const walls = m.walls.map((w) => {
    const horiz = Math.abs(w.y2 - w.y1) < Math.abs(w.x2 - w.x1), k = horiz ? sx : sy;
    return { ...w, x1: r100(X(w.x1)), y1: r100(Y(w.y1)), x2: r100(X(w.x2)), y2: r100(Y(w.y2)), openings: (w.openings || []).map((o) => ({ ...o, pos: Math.round(o.pos * k) })) };
  });
  return { ...m, walls, labels: (m.labels || []).map((l) => ({ ...l, x: X(l.x), y: Y(l.y) })), items: (m.items || []).map((t) => ({ ...t, x: X(t.x), y: Y(t.y) })) };
}

/** Rektangel-model (kun ydervægge) – bruges til tag over én del af huset. */
export function rectWalls(r, t) {
  return wallsFromPolygon([[r.x0, r.y0], [r.x1, r.y0], [r.x1, r.y1], [r.x0, r.y1]], t);
}
