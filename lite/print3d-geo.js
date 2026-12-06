// 3D-print: rene geometrifunktioner (testes i node). Alle mål i mm, z op. En mesh er { tris: number[] } med 9 tal pr. trekant
// (x,y,z for tre hjørner, mod uret set udefra). Foto → relief/lithophane, foto → silhuet (ekstrudering), primitiver fra AI,
// parametriske skabeloner og husmodel i skala. Binær STL, volumen, vægt og printtid.

export const MATERIALS = { PLA: 1.24, PETG: 1.27, ABS: 1.04, TPU: 1.21, Resin: 1.12 };

const mesh = () => ({ tris: [] });
const T = (m, a, b, c) => { m.tris.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]); };
const Q = (m, a, b, c, d) => { T(m, a, b, c); T(m, a, c, d); };
export const merge = (...ms) => ({ tris: ms.flatMap((m) => m.tris) });
export const triCount = (m) => m.tris.length / 9;

/** Gråtoner 0..1 fra RGBA-pixels (fx canvas ImageData.data). */
export function toGray(rgba, w, h) {
  const g = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) g[i] = (0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2]) / 255 * (rgba[i * 4 + 3] / 255) + (1 - rgba[i * 4 + 3] / 255);
  return g;
}

/** Let udglatning (3×3 boksfilter) – fjerner støj, så printet bliver pænt. */
export function blur(g, w, h, passes = 1) {
  let a = g;
  for (let p = 0; p < passes; p++) {
    const b = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let s = 0, n = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < w && Y < h) { s += a[Y * w + X]; n++; } }
      b[y * w + x] = s / n;
    }
    a = b;
  }
  return a;
}

/**
 * Højdekort → lukket solid. Relief: mørk = høj (eller lys med invert). Lithophane: mørk = tyk (lys skinner igennem de tynde steder).
 * widthMm bestemmer bredden; dybden følger billedets format. base = bundtykkelse, depth = relief-højde over bunden.
 */
export function heightmapSolid(g, w, h, { widthMm = 100, base = 1.2, depth = 3, invert = false, frame = 0 } = {}) {
  const px = widthMm / (w - 1), Dm = (h - 1) * px, m = mesh();
  const z = (x, y) => {
    const v = invert ? g[y * w + x] : 1 - g[y * w + x];             // mørk = høj (relief) / tyk (lithophane)
    const edge = frame > 0 && (x < frame || y < frame || x >= w - frame || y >= h - frame);
    return base + (edge ? depth : v * depth);
  };
  const P = (x, y) => [x * px, Dm - y * px, z(x, y)], B = (x, y) => [x * px, Dm - y * px, 0];
  for (let y = 0; y < h - 1; y++) for (let x = 0; x < w - 1; x++) {
    Q(m, P(x, y + 1), P(x + 1, y + 1), P(x + 1, y), P(x, y));                    // top (mod uret set oppefra)
    Q(m, B(x, y), B(x + 1, y), B(x + 1, y + 1), B(x, y + 1));                    // bund
  }
  for (let x = 0; x < w - 1; x++) { Q(m, B(x, h - 1), B(x + 1, h - 1), P(x + 1, h - 1), P(x, h - 1)); Q(m, B(x + 1, 0), B(x, 0), P(x, 0), P(x + 1, 0)); }
  for (let y = 0; y < h - 1; y++) { Q(m, B(0, y), B(0, y + 1), P(0, y + 1), P(0, y)); Q(m, B(w - 1, y + 1), B(w - 1, y), P(w - 1, y), P(w - 1, y + 1)); }
  return m;
}

/** Silhuet: pixels mørkere end tærsklen (eller lysere med invert) bliver til "materiale". */
export function maskFrom(g, w, h, threshold = 0.5, invert = false) {
  const m = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) m[i] = (invert ? g[i] > threshold : g[i] < threshold) ? 1 : 0;
  return m;
}

/** Behold kun den største sammenhængende figur (fjerner prikker og støj). */
export function largestBlob(mask, w, h) {
  const lab = new Int32Array(w * h), sizes = [0];
  for (let i = 0; i < w * h; i++) {
    if (!mask[i] || lab[i]) continue;
    const id = sizes.length, st = [i]; lab[i] = id; let n = 0;
    while (st.length) { const j = st.pop(); n++; const x = j % w, y = (j / w) | 0;
      for (const k of [x > 0 ? j - 1 : -1, x < w - 1 ? j + 1 : -1, y > 0 ? j - w : -1, y < h - 1 ? j + w : -1]) if (k >= 0 && mask[k] && !lab[k]) { lab[k] = id; st.push(k); } }
    sizes.push(n);
  }
  const best = sizes.indexOf(Math.max(...sizes.slice(1), 0));
  return Uint8Array.from(lab, (l) => (l === best && best > 0 ? 1 : 0));
}

/** Ekstrudér en maske til en lukket solid (kun ydre flader – vandtæt for slicere). */
export function extrudeMask(mask, w, h, { widthMm = 80, height = 5 } = {}) {
  const s = widthMm / w, m = mesh(), D = h * s, at = (x, y) => (x >= 0 && y >= 0 && x < w && y < h ? mask[y * w + x] : 0);
  for (let y = 0; y < h; y++) {
    for (let x2 = 0; x2 < w; x2++) {
      if (!at(x2, y)) continue;
      const x0 = x2 * s, x1 = (x2 + 1) * s, y0 = D - (y + 1) * s, y1 = D - y * s;
      Q(m, [x0, y0, height], [x1, y0, height], [x1, y1, height], [x0, y1, height]);
      Q(m, [x0, y1, 0], [x1, y1, 0], [x1, y0, 0], [x0, y0, 0]);
      if (!at(x2, y - 1)) Q(m, [x1, y1, 0], [x0, y1, 0], [x0, y1, height], [x1, y1, height]);   // nord (y1)
      if (!at(x2, y + 1)) Q(m, [x0, y0, 0], [x1, y0, 0], [x1, y0, height], [x0, y0, height]);   // syd
      if (!at(x2 - 1, y)) Q(m, [x0, y1, 0], [x0, y0, 0], [x0, y0, height], [x0, y1, height]);   // vest
      if (!at(x2 + 1, y)) Q(m, [x1, y0, 0], [x1, y1, 0], [x1, y1, height], [x1, y0, height]);   // øst
    }
  }
  return m;
}

// ---------------- Primitiver ----------------
export function box(w, d, h, [x, y, z] = [0, 0, 0]) {
  const m = mesh(), p = (i, j, k) => [x + i * w, y + j * d, z + k * h];
  Q(m, p(0, 0, 1), p(1, 0, 1), p(1, 1, 1), p(0, 1, 1)); Q(m, p(0, 1, 0), p(1, 1, 0), p(1, 0, 0), p(0, 0, 0));
  Q(m, p(0, 0, 0), p(1, 0, 0), p(1, 0, 1), p(0, 0, 1)); Q(m, p(1, 1, 0), p(0, 1, 0), p(0, 1, 1), p(1, 1, 1));
  Q(m, p(0, 1, 0), p(0, 0, 0), p(0, 0, 1), p(0, 1, 1)); Q(m, p(1, 0, 0), p(1, 1, 0), p(1, 1, 1), p(1, 0, 1));
  return m;
}
/** Cylinder/kegle/rør: r1 bund, r2 top, hole = indre radius (rør/afstandsstykke). */
export function cylinder(r1, h, { r2 = r1, hole = 0, seg = 48, at = [0, 0, 0] } = {}) {
  const m = mesh(), [cx, cy, cz] = at, P = (r, a, z) => [cx + r * Math.cos(a), cy + r * Math.sin(a), cz + z];
  for (let i = 0; i < seg; i++) {
    const a = (i / seg) * 2 * Math.PI, b = ((i + 1) / seg) * 2 * Math.PI;
    Q(m, P(r1, a, 0), P(r1, b, 0), P(r2, b, h), P(r2, a, h));
    if (hole > 0) {
      Q(m, P(hole, b, 0), P(hole, a, 0), P(hole, a, h), P(hole, b, h));
      Q(m, P(hole, a, h), P(r2, a, h), P(r2, b, h), P(hole, b, h)); Q(m, P(hole, b, 0), P(r1, b, 0), P(r1, a, 0), P(hole, a, 0));
    } else { if (r2 > 0) T(m, [cx, cy, cz + h], P(r2, a, h), P(r2, b, h)); T(m, [cx, cy, cz], P(r1, b, 0), P(r1, a, 0)); }
  }
  return m;
}
export function sphere(r, { seg = 32, at = [0, 0, 0] } = {}) {
  const m = mesh(), rings = seg / 2, [cx, cy, cz] = at, P = (i, j) => { const t = (i / rings) * Math.PI, f = (j / seg) * 2 * Math.PI; return [cx + r * Math.sin(t) * Math.cos(f), cy + r * Math.sin(t) * Math.sin(f), cz + r * Math.cos(t)]; };
  for (let i = 0; i < rings; i++) for (let j = 0; j < seg; j++) {
    const a = P(i, j), b = P(i + 1, j), c = P(i + 1, j + 1), d = P(i, j + 1);
    if (i === 0) T(m, a, b, c); else if (i === rings - 1) T(m, a, b, d); else Q(m, a, b, c, d);
  }
  return m;
}
/** Drej/flyt en mesh: rot i grader om z (og evt. x, y). */
export function transform(m0, { at = [0, 0, 0], rot = [0, 0, 0], scale = 1 } = {}) {
  const [ax, ay, az] = rot.map((d) => (d * Math.PI) / 180), out = new Array(m0.tris.length);
  const cx = Math.cos(ax), sx = Math.sin(ax), cy = Math.cos(ay), sy = Math.sin(ay), cz = Math.cos(az), sz = Math.sin(az);
  for (let i = 0; i < m0.tris.length; i += 3) {
    let x = m0.tris[i] * scale, y = m0.tris[i + 1] * scale, z = m0.tris[i + 2] * scale;
    [y, z] = [y * cx - z * sx, y * sx + z * cx]; [x, z] = [x * cy + z * sy, -x * sy + z * cy]; [x, y] = [x * cz - y * sz, x * sz + y * cz];
    out[i] = x + at[0]; out[i + 1] = y + at[1]; out[i + 2] = z + at[2];
  }
  return { tris: out };
}

/** Plade w×d×t med et rundt hul (Ø 2r) i (hx, hy): kvadratisk "ring" om hullet + fire plader rundt om. Vandtæt nok til slicere. */
export function holePlate(w, d, t, hx, hy, r, seg = 48) {
  const s = Math.min(hx, w - hx, hy, d - hy, r + 4), m = mesh();
  const I = (a, z) => [hx + r * Math.cos(a), hy + r * Math.sin(a), z];
  const O = (a, z) => { const c = Math.cos(a), sn = Math.sin(a), k = s / Math.max(Math.abs(c), Math.abs(sn)); return [hx + k * c, hy + k * sn, z]; };
  for (let i = 0; i < seg; i++) {
    const a = (i / seg) * 2 * Math.PI, b = ((i + 1) / seg) * 2 * Math.PI;
    Q(m, I(a, t), O(a, t), O(b, t), I(b, t)); Q(m, I(b, 0), O(b, 0), O(a, 0), I(a, 0));
    Q(m, I(b, 0), I(a, 0), I(a, t), I(b, t)); Q(m, O(a, 0), O(b, 0), O(b, t), O(a, t));
  }
  const parts = [m];
  if (hx - s > 0.01) parts.push(box(hx - s, d, t));
  if (w - hx - s > 0.01) parts.push(box(w - hx - s, d, t, [hx + s, 0, 0]));
  if (hy - s > 0.01) parts.push(box(2 * s, hy - s, t, [hx - s, 0, 0]));
  if (d - hy - s > 0.01) parts.push(box(2 * s, d - hy - s, t, [hx - s, hy + s, 0]));
  return merge(...parts);
}

/** AI-model: [{type:"box"|"cylinder"|"cone"|"sphere"|"tube", size/r/h, at, rot}] → mesh. Ugyldige dele springes over. */
export function fromPrimitives(parts = []) {
  const ms = [];
  for (const p of parts.slice(0, 80)) {
    const at = (p.at || p.pos || [0, 0, 0]).map(Number), rot = (p.rot || [0, 0, 0]).map(Number);
    let g = null;
    const num = (v, d) => (Number.isFinite(+v) && +v > 0 ? +v : d);
    if (p.type === "box") { const [w, d, h] = (p.size || [10, 10, 10]).map((v) => num(v, 10)); g = box(w, d, h, [-w / 2, -d / 2, 0]); }
    else if (p.type === "cylinder") g = cylinder(num(p.r, 5), num(p.h, 10));
    else if (p.type === "cone") g = cylinder(num(p.r, 5), num(p.h, 10), { r2: Math.max(0, +p.r2 || 0) });
    else if (p.type === "tube") g = cylinder(num(p.r, 8), num(p.h, 10), { hole: Math.min(num(p.hole, 4), num(p.r, 8) - 0.8) });
    else if (p.type === "sphere") g = sphere(num(p.r, 5), { at: [0, 0, num(p.r, 5)] });
    if (g) ms.push(transform(g, { at, rot }));
  }
  return merge(...ms);
}
export const PRIMITIVE_PROMPT = `Du er 3D-modellør til FDM-print. Ud fra billedet: genskab genstanden som enkle primitiver i millimeter (z op, bunden på z=0).
Svar KUN med JSON: {"navn":"…","parts":[{"type":"box","size":[b,d,h],"at":[x,y,z],"rot":[0,0,grader]},{"type":"cylinder","r":5,"h":20,"at":[x,y,z]},{"type":"cone","r":5,"r2":0,"h":10,"at":[…]},{"type":"tube","r":10,"hole":7,"h":20,"at":[…]},{"type":"sphere","r":5,"at":[…]}],"note":"kort tip om print"}
Box er centreret i x/y og starter i z. Cylinder/kegle/rør står på z. Brug 3–40 dele, realistiske mål og ingen svævende dele.`;

// ---------------- Skabeloner ----------------
export const TEMPLATES = {
  aeske: { navn: "Æske med låg", felter: [["b", "Bredde", 60], ["d", "Dybde", 40], ["h", "Højde", 30], ["t", "Vægtykkelse", 2], ["tol", "Tolerance låg", 0.3]] },
  beslag: { navn: "Vinkelbeslag", felter: [["l", "Længde", 40], ["b", "Bredde", 20], ["t", "Tykkelse", 4], ["hul", "Skruehul Ø", 4.5]] },
  afstand: { navn: "Afstandsstykke / skive", felter: [["D", "Ydre Ø", 20], ["d", "Indre Ø", 8.5], ["h", "Højde", 5]] },
  krog: { navn: "Vægkrog", felter: [["b", "Bredde", 18], ["h", "Højde", 50], ["t", "Tykkelse", 5], ["u", "Udhæng", 25]] },
  skilt: { navn: "Navneskilt (plade)", felter: [["b", "Bredde", 90], ["h", "Højde", 30], ["t", "Tykkelse", 3]] },
};
export function template(key, v = {}) {
  const f = Object.fromEntries((TEMPLATES[key]?.felter || []).map(([k, , d]) => [k, Number.isFinite(+v[k]) && +v[k] > 0 ? +v[k] : d]));
  if (key === "aeske") {
    const { b, d, h, t, tol } = f, gap = 10;
    const bundE = merge(box(b, d, t), box(b, t, h), box(b, t, h, [0, d - t, 0]), box(t, d - 2 * t, h, [0, t, 0]), box(t, d - 2 * t, h, [b - t, t, 0]));
    const lx = b + gap, li = [lx + t + tol, t + tol, t], lw = b - 2 * t - 2 * tol, ld = d - 2 * t - 2 * tol;
    const laag = merge(box(b, d, t, [lx, 0, 0]), box(lw, t, 6, li), box(lw, t, 6, [li[0], li[1] + ld - t, t]), box(t, ld - 2 * t, 6, [li[0], li[1] + t, t]), box(t, ld - 2 * t, 6, [li[0] + lw - t, li[1] + t, t]));
    return merge(bundE, laag);
  }
  if (key === "beslag") {
    const { l, b, t, hul } = f, r = Math.min(hul / 2, b / 2 - 1.5);
    const plate = holePlate(l, b, t, l * 0.6, b / 2, r);
    return merge(plate, transform(plate, { rot: [0, -90, 0], at: [t, 0, 0] }), box(t, b, t));
  }
  if (key === "afstand") return cylinder(f.D / 2, f.h, { hole: Math.min(f.d / 2, f.D / 2 - 0.8), seg: 64 });
  if (key === "krog") { const { b, h, t, u } = f; return merge(box(b, t, h), box(b, u, t, [0, t, 0]), box(b, t, Math.min(15, h / 3), [0, t + u - t, 0])); }
  if (key === "skilt") { const { b, h, t } = f; return box(b, h, t); }
  throw new Error("Ukendt skabelon");
}

/** Husmodel fra CAD-tegningen (cad.js mesh3d) i skala 1:N med bundplade. */
export function houseMesh(m3, { scale = 100, plate = 2, groups = null, base = true } = {}) {
  const out = mesh(), k = 1 / scale;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const f of m3.faces) {
    if (groups && !groups.includes(f.g)) continue;
    const p = f.v.map((i) => m3.vertices[i]).map(([x, y, z]) => [x * k, y * k, z * k + plate]);
    for (const q of p) { x0 = Math.min(x0, q[0]); y0 = Math.min(y0, q[1]); x1 = Math.max(x1, q[0]); y1 = Math.max(y1, q[1]); }
    T(out, p[0], p[1], p[2]); if (p.length === 4) T(out, p[0], p[2], p[3]);
  }
  if (!out.tris.length) throw new Error("Tegningen er tom");
  return base ? merge(out, box(x1 - x0 + 6, y1 - y0 + 6, plate, [x0 - 3, y0 - 3, 0])) : out;
}

// ---------------- Mål, volumen og STL ----------------
export function bbox(m) {
  const t = m.tris; let a = [Infinity, Infinity, Infinity], b = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < t.length; i += 3) for (let k = 0; k < 3; k++) { a[k] = Math.min(a[k], t[i + k]); b[k] = Math.max(b[k], t[i + k]); }
  return { min: a, max: b, size: b.map((v, k) => v - a[k]) };
}
/** Læg modellen på printpladen (z=0) og centrér den om origo. */
export function placeOnBed(m) {
  const b = bbox(m), dx = -(b.min[0] + b.max[0]) / 2, dy = -(b.min[1] + b.max[1]) / 2, dz = -b.min[2];
  return { tris: m.tris.map((v, i) => v + (i % 3 === 0 ? dx : i % 3 === 1 ? dy : dz)) };
}
/** Volumen i mm³ (signeret tetraeder-sum – korrekt for lukkede meshes; overlappende dele tælles dobbelt). */
export function volume(m) {
  const t = m.tris; let v = 0;
  for (let i = 0; i < t.length; i += 9) v += (t[i] * (t[i + 4] * t[i + 8] - t[i + 5] * t[i + 7]) - t[i + 1] * (t[i + 3] * t[i + 8] - t[i + 5] * t[i + 6]) + t[i + 2] * (t[i + 3] * t[i + 7] - t[i + 4] * t[i + 6])) / 6;
  return Math.abs(v);
}
/** Gram og printtid (groft: vægge + 15–20 % fyld ≈ 45 % af massivt; ca. 12 g/time på en almindelig FDM-printer). */
export function printStats(m, { material = "PLA", infill = 0.2 } = {}) {
  const v = volume(m) / 1000, b = bbox(m), area = v > 0 ? v : 0;
  const eff = Math.min(1, 0.3 + infill * 0.75), gram = area * (MATERIALS[material] || 1.24) * eff;
  return { cm3: Math.round(v * 10) / 10, gram: Math.round(gram), timer: Math.round((gram / 12 + 0.15) * 10) / 10, size: b.size.map((s) => Math.round(s * 10) / 10), trekanter: triCount(m) };
}
export function toBinarySTL(m, name = "jarvis") {
  const n = triCount(m), buf = new ArrayBuffer(84 + n * 50), dv = new DataView(buf);
  const head = `Jarvis 3D-print: ${name}`.slice(0, 79);
  for (let i = 0; i < head.length; i++) dv.setUint8(i, head.charCodeAt(i) & 0x7f);
  dv.setUint32(80, n, true);
  const t = m.tris;
  for (let i = 0, o = 84; i < n; i++, o += 50) {
    const j = i * 9, ux = t[j + 3] - t[j], uy = t[j + 4] - t[j + 1], uz = t[j + 5] - t[j + 2], vx = t[j + 6] - t[j], vy = t[j + 7] - t[j + 1], vz = t[j + 8] - t[j + 2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const L = Math.hypot(nx, ny, nz) || 1; nx /= L; ny /= L; nz /= L;
    dv.setFloat32(o, nx, true); dv.setFloat32(o + 4, ny, true); dv.setFloat32(o + 8, nz, true);
    for (let k = 0; k < 9; k++) dv.setFloat32(o + 12 + k * 4, t[j + k], true);
    dv.setUint16(o + 48, 0, true);
  }
  return buf;
}
/** Tjek: hver kant skal deles af præcis to trekanter (vandtæt). Returnerer antal "åbne" kanter. */
export function openEdges(m) {
  const key = (a, b) => (a < b ? a + "|" + b : b + "|" + a), cnt = new Map(), t = m.tris, R = (v) => Math.round(v * 1e4) + 0, P = (i) => `${R(t[i])},${R(t[i + 1])},${R(t[i + 2])}`;
  for (let i = 0; i < t.length; i += 9) { const p = [P(i), P(i + 3), P(i + 6)]; for (let k = 0; k < 3; k++) { const e = key(p[k], p[(k + 1) % 3]); cnt.set(e, (cnt.get(e) || 0) + 1); } }
  let open = 0; for (const c of cnt.values()) if (c % 2) open++;
  return open;
}
