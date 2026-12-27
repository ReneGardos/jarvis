// Rigtige 3D-modeller: en liste af dele i millimeter → ét massivt, lukket legeme, der kan ses fra alle sider og printes.
//   spec = { navn, parts: [del], s?: [sx,sy,sz] }   (x = højre, y = bagud, z = op · forsiden vender mod -y)
//   del  = { type, at:[x,y,z] (midten), rot:[°,°,°], color, name, cut?, blend?, mirror?, ring?, hollow? … }
// Hver del er en afstandsfunktion (hvor langt er der til overfladen?). Så kan dele smelte blødt sammen, skæres ud af hinanden og blive
// til ét net uden huller – også når de overlapper. Rene funktioner (tests/form3d.test.js).
import { farveVed } from "./print3d-foto.js";
import { leddel, ledSnit } from "./print3d-liv.js";
import { TEGNINGER, flade, fladeNavn, tegning } from "./form3d-flade.js";

export const TYPES = ["box", "cyl", "ball", "pill", "ring", "turn", "plate", "tube", "text", "gevind", "net"];
/** Hentede filer (STL, 3MF, OBJ) som afstandsfelter: id → { d, n:[x,y,z], lo, h, size }. Se print3d-pro.js. */
export const NET = new Map();
const num = (v, lo, hi, d) => { const n = Number(v); return v !== null && v !== "" && Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
const v3 = (a, d, lo = -600, hi = 600) => (Array.isArray(a) ? [0, 1, 2].map((i) => num(a[i], lo, hi, d[i])) : typeof a === "number" && d[0] > 0 ? [a, a, a].map((x) => num(x, lo, hi, 10)) : [...d]);
const hex = (c, d = "") => (/^#[0-9a-f]{6}$/i.test(c || "") ? c.toLowerCase() : /^#[0-9a-f]{3}$/i.test(c || "") ? "#" + [...c.slice(1)].map((x) => x + x).join("").toLowerCase() : d);
const ALIAS = { cylinder: "cyl", cone: "cyl", kegle: "cyl", sphere: "ball", ellipsoid: "ball", kugle: "ball", capsule: "pill", torus: "ring", lathe: "turn", revolve: "turn", extrude: "plate", polygon: "plate", path: "tube", kasse: "box", cube: "box", tekst: "text", thread: "gevind", mesh: "net" };

/** Bløde kurver gennem punkterne (Catmull-Rom). Ren funktion. */
export function smooth(pts, closed = false, k = 6) {
  const n = pts.length; if (n < 3) return pts; const out = [], at = (i) => (closed ? pts[(i + n) % n] : pts[Math.max(0, Math.min(n - 1, i))]);
  for (let i = 0; i < (closed ? n : n - 1); i++) { const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)]; for (let j = 0; j < k; j++) { const t = j / k; out.push(b.map((_, m) => 0.5 * (2 * b[m] + (c[m] - a[m]) * t + (2 * a[m] - 5 * b[m] + 4 * c[m] - d[m]) * t * t + (3 * b[m] - a[m] - 3 * c[m] + d[m]) * t * t * t))); } }
  if (!closed) out.push(pts[n - 1]); return out;
}
/** Gør delene sikre: kendte typer og mål i mm. Højst 90 dele. Ren funktion. */
export function cleanForm(list) {
  const out = [];
  for (const p of (Array.isArray(list) ? list : []).slice(0, 260)) {
    const raw = String(p?.type || p?.kind || "").toLowerCase(), type = ALIAS[raw] || raw; if (!TYPES.includes(type)) continue;
    const o = { type }; const name = String(p.name || p.label || p.navn || "").trim().slice(0, 30); if (name) o.name = name;
    if (type === "box") { o.size = v3(p.size, [20, 20, 20], 0.4, 600); o.r = num(p.r, 0, Math.min(...o.size) / 2, 0); }
    if (type === "cyl") { o.r = num(p.r, raw === "cone" || raw === "kegle" ? 0 : 0.3, 300, 10); o.r2 = num(p.r2, 0, 300, raw === "cone" || raw === "kegle" ? 0 : o.r); if (o.r + o.r2 < 0.3) continue; o.h = num(p.h, 0.4, 600, 20); o.edge = num(p.edge, 0, Math.min(o.h / 2, Math.max(o.r, o.r2)) * 0.98, 0); }
    if (type === "ball") o.size = Array.isArray(p.size) ? v3(p.size, [20, 20, 20], 0.4, 600) : Array(3).fill(2 * num(p.r, 0.2, 300, 10)); if (type === "ball" && +p.egg) o.egg = num(p.egg, -0.7, 0.7, 0); if ((type === "box" || type === "plate") && p.taper != null && +p.taper !== 1) o.taper = num(p.taper, 0.05, 3, 1);
    if (type === "pill") { o.a = v3(p.a, [0, 0, 0]); o.b = v3(p.b, [0, 0, 20]); o.r = num(p.r, 0.3, 200, 4); o.r2 = num(p.r2, 0.2, 200, o.r); }
    if (type === "ring") { o.R = num(p.R ?? p.radius, 0.6, 300, 10); o.r = num(p.r, 0.3, Math.max(0.3, o.R * 0.98), 2); }
    if (type === "turn" || type === "plate") {
      const P = (Array.isArray(p.points) ? p.points : []).slice(0, 400).filter((q) => Array.isArray(q) && q.length >= 2 && q.every((x) => Number.isFinite(+x))).map((q) => [num(q[0], type === "turn" ? 0 : -400, 400, 0), num(q[1], -600, 600, 0)]); if (P.length < 3 && !(type === "turn" && P.length === 2)) continue; o.points = P; if (p.smooth) o.smooth = true;
      if (type === "plate") { o.h = num(p.h, 0.4, 600, 4); o.r = num(p.r, 0, o.h / 2, 0); if (p.twist) o.twist = num(p.twist, -360, 360, 0); }
    }
    if (type === "tube") { const P = (Array.isArray(p.points) ? p.points : []).slice(0, 40).filter((q) => Array.isArray(q) && q.length >= 3).map((q) => v3(q, [0, 0, 0])); if (P.length < 2) continue; o.points = P; o.r = num(p.r, 0.3, 100, 3); o.r2 = num(p.r2, 0.2, 100, o.r); if (p.smooth !== false) o.smooth = true; if (Array.isArray(p.radii) && p.radii.length === P.length) o.radii = p.radii.map((v) => num(v, 0.2, 200, o.r)); }
    if (type === "gevind") { o.r = num(p.r, 1, 150, 4); o.h = num(p.h, 1, 400, 20); o.pitch = num(p.pitch, 0.4, 20, Math.max(0.5, o.r * 0.3)); }
    if (type === "net") { if (!p.fil) continue; o.fil = String(p.fil); o.size = v3(p.size, [20, 20, 20], 0.4, 2000); if (p.foto) o.foto = true; }
    if (type === "text") { o.text = String(p.text || "").trim().slice(0, 40); if (!o.text) continue; o.size = num(Array.isArray(p.size) ? p.size[1] : p.size, 2, 200, 12); o.h = num(p.h, 0.4, 100, 2); }
    if (!["pill", "tube"].includes(type) || p.at) o.at = v3(p.at || p.pos, [0, 0, 0]);
    if (Array.isArray(p.rot) && p.rot.some((x) => +x)) o.rot = v3(p.rot, [0, 0, 0], -720, 720);
    if (p.cut) o.cut = true; if (+p.blend > 0) o.blend = num(p.blend, 0, 60, 0); if (+p.hollow > 0 && !["pill", "tube", "ring", "ball", "text"].includes(type)) o.hollow = num(p.hollow, 0.8, 40, 2);
    if (["gyroid", "hex"].includes(p.gitter) && type !== "text") { o.gitter = p.gitter; o.celle = num(p.celle, 3, 80, 12); o.vaeg = num(p.vaeg, 0.8, 12, 1.6); }
    { const f = fladeNavn(p.overflade || p.texture); if (f && !["text", "gevind"].includes(type) && !p.cut) { o.overflade = f; o.dybde = num(p.dybde, 0.2, 8, 0.8); o.moenster = num(p.moenster ?? p.mønster, 1, 80, 6); } }
    if (TEGNINGER.includes(p.tegning) && /^#[0-9a-f]{6}$/i.test(p.farve2 || "")) { o.tegning = p.tegning; o.farve2 = p.farve2.toLowerCase(); o.tegnstr = num(p.tegnstr, 1, 200, 10); if (p.tegnz != null) o.tegnz = num(p.tegnz, -2000, 2000, 0); if (p.tegnakse === "z") o.tegnakse = "z"; }
    if (Array.isArray(p.row) && Math.round(+p.row[0]) > 1 && p.row.slice(1, 4).some((x) => +x)) o.row = [Math.min(60, Math.round(+p.row[0])), ...v3(p.row.slice(1, 4), [0, 0, 0])];
    if (p.mirror === "x" || p.mirror === "y" || p.mirror === true) o.mirror = p.mirror === "y" ? "y" : "x"; const ring = Math.round(num(p.copies ?? (typeof p.ring === "number" ? p.ring : 0), 0, 60, 0)); if (ring > 1) o.copies = ring;
    if (Array.isArray(p.o)) o.o = v3(p.o, [0, 0, 0]); const c = hex(p.color || p.fill); if (c) o.color = c; out.push(o);
  }
  return out;
}

// ---------- Afstanden til hver slags del ----------
const L2 = (a, b) => Math.sqrt(a * a + b * b), L3 = (a, b, c) => Math.sqrt(a * a + b * b + c * c);
/** Afstand til en flad figur (negativ indeni). skip: kanter, der ikke er overflade (omdrejningsaksen). */
function flat(P, skip = null) {
  const n = P.length, E = P.map((a, i) => { const b = P[(i + 1) % n], ex = b[0] - a[0], ey = b[1] - a[1]; return [a[0], a[1], ex, ey, ex * ex + ey * ey || 1e-9, b[1], !!skip?.(a, b)]; });
  return (x, y) => { let d = Infinity, ind = false; for (const e of E) { const wx = x - e[0], wy = y - e[1]; if (!e[6]) { const t = Math.max(0, Math.min(1, (wx * e[2] + wy * e[3]) / e[4])), dx = wx - e[2] * t, dy = wy - e[3] * t, q = dx * dx + dy * dy; if (q < d) d = q; } if (e[1] > y !== e[5] > y && x < e[0] + (e[2] * (y - e[1])) / (e[5] - e[1])) ind = !ind; } return ind ? -Math.sqrt(d) : Math.sqrt(d); };
}
const slab = (d2, z, h, r = 0) => { const a = d2 + r, b = Math.abs(z) - h / 2 + r; return Math.min(Math.max(a, b), 0) + L2(Math.max(a, 0), Math.max(b, 0)) - r; };
/** → { d(x,y,z), lo, hi } i delens egne koordinater. field(text) → { d2(x,y), w } leverer bogstaver (kun i browseren). */
function local(p, field, ud = 0) {
  let d, lo, hi;
  if (p.type === "box" && p.taper) { // smallere eller bredere foroven
    const [a, b, c] = p.size.map((v) => v / 2), t = p.taper, r = Math.min(p.r || 0, a, b, c, a * t, b * t), sl = 1 / Math.sqrt(1 + (Math.max(a, b) * (1 - t) / (2 * c)) ** 2); d = (x, y, z) => { const k = 1 + (t - 1) * Math.max(0, Math.min(1, (z / c + 1) / 2)), u = (Math.abs(x) - a * k) * sl + r, v = (Math.abs(y) - b * k) * sl + r, w = Math.abs(z) - c + r; return Math.min(Math.max(u, v, w), 0) + L3(Math.max(u, 0), Math.max(v, 0), Math.max(w, 0)) - r; }; const q = Math.max(1, t); hi = [a * q, b * q, c]; }
  else if (p.type === "box") { const [a, b, c] = p.size.map((v) => v / 2), r = Math.min(p.r || 0, a, b, c); d = (x, y, z) => { const u = Math.abs(x) - a + r, v = Math.abs(y) - b + r, w = Math.abs(z) - c + r; return Math.min(Math.max(u, v, w), 0) + L3(Math.max(u, 0), Math.max(v, 0), Math.max(w, 0)) - r; }; hi = [a, b, c]; }
  else if (p.type === "cyl") {
    const e = p.edge || 0, h = p.h / 2 - e, r1 = Math.max(0, p.r - e), r2 = Math.max(0, p.r2 - e), k2x = r2 - r1, k2y = 2 * h, kk = k2x * k2x + k2y * k2y || 1e-9;
    d = (x, y, z) => { const q = L2(x, y), cax = q - Math.min(q, z < 0 ? r1 : r2), cay = Math.abs(z) - h, t = Math.max(0, Math.min(1, ((r2 - q) * k2x + (h - z) * k2y) / kk)), cbx = q - r2 + k2x * t, cby = z - h + k2y * t, s = cbx < 0 && cay < 0 ? -1 : 1; return s * Math.sqrt(Math.min(cax * cax + cay * cay, cbx * cbx + cby * cby)) - e; };
    const R = Math.max(p.r, p.r2); hi = [R, R, p.h / 2];
  } else if (p.type === "ball") { const [a, b, c] = p.size.map((v) => v / 2), m = Math.min(a, b, c); d = (x, y, z) => { const k0 = L3(x / a, y / b, z / c), k1 = L3(x / (a * a), y / (b * b), z / (c * c)); return k1 < 1e-6 ? -m : (k0 * (k0 - 1)) / k1; }; hi = [a, b, c]; if (p.egg) { const o = d, g = p.egg, w = 1 + Math.abs(g) * 0.5; d = (x, y, z) => { const k = 1 / (1 - g * Math.max(-1, Math.min(1, z / c)) * 0.5); return (o(x * k, y * k, z) / Math.max(1, k)) * 0.9; }; hi = [a * w, b * w, c]; } }
  else if (p.type === "ring") { d = (x, y, z) => L2(L2(x, y) - p.R, z) - p.r; hi = [p.R + p.r, p.R + p.r, p.r]; }
  else if (p.type === "pill" || p.type === "tube") {
    const P = p.type === "pill" ? [p.a, p.b] : p.smooth && p.points.length > 2 ? smooth(p.points, false, p.radii ? 12 : 5) : p.points, n = P.length - 1, RR = p.radii && Array.from({ length: n + 1 }, (_, i) => { const t = (i / n) * (p.radii.length - 1), k = Math.min(p.radii.length - 2, Math.floor(t)), f = t - k, e = f * f * (3 - 2 * f); return p.radii[k] + (p.radii[k + 1] - p.radii[k]) * e; }), S = P.slice(0, n).map((a, i) => { const b = P[i + 1], u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]; return [...a, ...u, u[0] * u[0] + u[1] * u[1] + u[2] * u[2] || 1e-9, ...(RR ? [RR[i], RR[i + 1] - RR[i]] : [p.r + ((p.r2 - p.r) * i) / n, (p.r2 - p.r) / n])]; });
    d = (x, y, z) => { let m = Infinity; for (const s of S) { const wx = x - s[0], wy = y - s[1], wz = z - s[2], t = Math.max(0, Math.min(1, (wx * s[3] + wy * s[4] + wz * s[5]) / s[6])), q = L3(wx - s[3] * t, wy - s[4] * t, wz - s[5] * t) - s[7] - s[8] * t; if (q < m) m = q; } return m; };
    const rr = (j) => RR ? RR[j] : p.r + ((p.r2 - p.r) * j) / n; lo = [0, 1, 2].map((i) => Math.min(...P.map((q, j) => q[i] - rr(j)))); hi = [0, 1, 2].map((i) => Math.max(...P.map((q, j) => q[i] + rr(j))));
  } else if (p.type === "turn") {
    let P = p.smooth ? smooth(p.points, false, 6).map(([r, z]) => [Math.max(0, r), z]) : p.points; if (P[0][0] > 0) P = [[0, P[0][1]], ...P]; if (P.at(-1)[0] > 0) P = [...P, [0, P.at(-1)[1]]];
    const f = flat(P, (a, b) => a[0] < 1e-6 && b[0] < 1e-6), R = Math.max(...P.map((q) => q[0])), z0 = Math.min(...P.map((q) => q[1])), z1 = Math.max(...P.map((q) => q[1])); d = (x, y, z) => f(L2(x, y), z); lo = [-R, -R, z0]; hi = [R, R, z1];
  } else if (p.type === "plate") {
    const P = p.smooth ? smooth(p.points, true, 6) : p.points, f = flat(P), xs = P.map((q) => q[0]), ys = P.map((q) => q[1]), R = Math.max(...P.map((q) => L2(...q)));
    if (p.twist) { const k = (p.twist * Math.PI) / 180 / p.h, sl = 1 / Math.sqrt(1 + (k * R) ** 2 * 0.6); d = (x, y, z) => { const a = -k * Math.max(-p.h / 2, Math.min(p.h / 2, z)), c = Math.cos(a), s = Math.sin(a); return slab(f(x * c - y * s, x * s + y * c) * sl, z, p.h, p.r); }; lo = [-R, -R, -p.h / 2]; hi = [R, R, p.h / 2]; }
    else { d = (x, y, z) => slab(f(x, y), z, p.h, p.r); lo = [Math.min(...xs), Math.min(...ys), -p.h / 2]; hi = [Math.max(...xs), Math.max(...ys), p.h / 2]; }
  } else if (p.type === "gevind") { // spiral med 60° flanker: radius svinger mellem top og bund, mens man går op
    const dyb = Math.min(p.pitch * 0.54, p.r * 0.45); d = (x, y, z) => { const u = z / p.pitch - Math.atan2(y, x) / (2 * Math.PI), f = Math.abs(u - Math.floor(u) - 0.5) * 2, a = (L2(x, y) - p.r + dyb * Math.min(1, Math.max(0, f * 1.25 - 0.125))) * 0.68; return Math.max(a, Math.abs(z) - p.h / 2, L2(x, y) + Math.abs(z) - p.r - p.h / 2 + dyb * 0.8); }; hi = [p.r, p.r, p.h / 2];
  } else if (p.type === "net") { const g = NET.get(p.fil); if (!g) return null; const k = p.size.map((v, i) => v / g.size[i]), mk = Math.min(...k), [nx, ny, nz] = g.n, D = g.d, sz = nx * ny;
    d = (x, y, z) => { const u = (x / k[0] - g.lo[0]) / g.h, v = (y / k[1] - g.lo[1]) / g.h, w = (z / k[2] - g.lo[2]) / g.h, a = Math.max(0, Math.min(nx - 1.001, u)), b = Math.max(0, Math.min(ny - 1.001, v)), c = Math.max(0, Math.min(nz - 1.001, w)), i = Math.floor(a), j = Math.floor(b), l = Math.floor(c), fa = a - i, fb = b - j, fc = c - l, q = i + nx * j + sz * l; const e = (o) => (D[o] * (1 - fa) + D[o + 1] * fa) * (1 - fb) + (D[o + nx] * (1 - fa) + D[o + nx + 1] * fa) * fb; return (e(q) * (1 - fc) + e(q + sz) * fc + L3(u - a, v - b, w - c) * g.h) * mk; }; hi = p.size.map((v) => v / 2);
  } else if (p.type === "text") { const f = field?.(p.text, p.size); if (!f) return null; d = (x, y, z) => slab(f.d2(x, y), z, p.h); hi = [f.w / 2, p.size * 0.75, p.h / 2]; }
  if (p.type === "plate" && p.taper) { const o = d, t = p.taper, q = Math.max(1, t); d = (x, y, z) => { const k = 1 / (1 + (t - 1) * Math.max(0, Math.min(1, z / p.h + 0.5))); return (o(x * k, y * k, z) / Math.max(1, k)) * 0.85; }; lo = [lo[0] * q, lo[1] * q, lo[2]]; hi = [hi[0] * q, hi[1] * q, hi[2]]; }
  lo ||= hi.map((v) => -v);
  if (p.overflade) { const rund = p.type === "cyl" ? Math.max(p.r, p.r2) : p.type === "ball" ? Math.max(p.size[0], p.size[1]) / 2 : p.type === "turn" ? hi[0] : p.type === "pill" ? Math.max(p.r, p.r2) : 0; d = flade(p, d, { rund, ud, ...(p.type === "pill" ? { akse: [p.a, p.b] } : {}) }); lo = lo.map((v) => v - p.dybde); hi = hi.map((v) => v + p.dybde); }
  if (p.hollow) { const t = Math.min(p.hollow, (hi[2] - lo[2]) * 0.45), top = hi[2] - t * 1.02, o = d; d = (x, y, z) => Math.max(o(x, y, z), -(o(x, y, Math.min(z, top)) + t)); }
  if (p.gitter) { // let gitter: gyroid (alle retninger) eller bikube (op igennem, med hel kant)
    const o = d, t = p.vaeg / 2, c = p.celle; if (p.gitter === "gyroid") { const k = (2 * Math.PI) / c; d = (x, y, z) => { const a = o(x, y, z); if (a > t) return a; const g = (Math.sin(k * x) * Math.cos(k * y) + Math.sin(k * y) * Math.cos(k * z) + Math.sin(k * z) * Math.cos(k * x)) / k; return Math.max(a, (Math.abs(g) - t) * 0.62); }; }
    else { const s3 = Math.sqrt(3), rim = Math.max(2, p.vaeg * 1.4), zm = (lo[2] + hi[2]) / 2, om = Array.from({ length: 8 }, (_, i) => [rim * Math.cos((i * Math.PI) / 4), rim * Math.sin((i * Math.PI) / 4)]), kant = (x, y) => { let m = -1e9; for (const [u, v] of om) m = Math.max(m, o(x + u, y + v, zm)); return -m; }; d = (x, y, z) => { const a = o(x, y, z); if (a > t) return a; const m = (v, q) => v - q * Math.round(v / q), w = (u, v) => { u = Math.abs(u); v = Math.abs(v); return Math.max(u, u * 0.5 + (v * s3) / 2); }, h1 = w(m(x, c), m(y, c * s3)), h2 = w(m(x + c / 2, c), m(y + (c * s3) / 2, c * s3)), hx = c / 2 - Math.min(h1, h2) - t; return Math.max(a, hx < 0 ? hx : Math.min(hx, kant(x, y))); }; }
  }
  return { d, lo, hi };
}
export const rotM = (r) => { const [a, b, c] = r.map((x) => (x * Math.PI) / 180), [ca, sa, cb, sb, cc, sc] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b), Math.cos(c), Math.sin(c)]; return [cb * cc, sa * sb * cc - ca * sc, ca * sb * cc + sa * sc, cb * sc, sa * sb * sc + ca * cc, ca * sb * sc - sa * cc, -sb, sa * cb, ca * cb]; };   // x, så y, så z – samme som print3d-geo
/** Specifikationen → de enkelte legemer, klar til at måle afstande i. Ren funktion. */
export function compile(spec, field) {
  const out = [], blød = Math.max(0, ...(spec.parts || []).map((p) => p.blend || 0)) * 0.36, s = spec.s || [1, 1, 1], ms = Math.min(...s);
  (spec.parts || []).forEach((p, idx) => {
    const g = local(p, field, blød); if (!g) return; const off = p.o || [0, 0, 0], tu = spec.turn ? rotM(spec.turn) : null, M = p.rot ? rotM(p.rot) : null, reps = [];
    for (let i = 0; i < (p.copies || 1); i++) for (const m of p.mirror ? [0, 1] : [0]) for (let q = 0; q < (p.row?.[0] || 1); q++) reps.push([(i * 2 * Math.PI) / (p.copies || 1), m ? p.mirror : "", q]);
    const tg = p.tegning && tegning({ ...p, tegnz: p.tegnz ?? 0 }), mal = tg && ((X, Y, Z) => { if (tu) [X, Y, Z] = [tu[0] * X + tu[3] * Y + tu[6] * Z, tu[1] * X + tu[4] * Y + tu[7] * Z, tu[2] * X + tu[5] * Y + tu[8] * Z]; return tg(X / s[0] - off[0], Y / s[1] - off[1], Z / s[2] - off[2]); });
    const at0 = p.at || [0, 0, 0]; for (const [a, mir, q] of reps) { const at = q ? at0.map((v, k) => v + p.row[k + 1] * q) : at0;
      const c = Math.cos(a), sn = Math.sin(a), fx = mir === "x" ? -1 : 1, fy = mir === "y" ? -1 : 1;
      const d = (X, Y, Z) => { if (tu) [X, Y, Z] = [tu[0] * X + tu[3] * Y + tu[6] * Z, tu[1] * X + tu[4] * Y + tu[7] * Z, tu[2] * X + tu[5] * Y + tu[8] * Z]; X = X / s[0] - off[0]; Y = Y / s[1] - off[1]; Z = Z / s[2] - off[2]; if (a) { const t = X * c + Y * sn; Y = Y * c - X * sn; X = t; } X = X * fx - at[0]; Y = Y * fy - at[1]; Z -= at[2]; return (M ? g.d(M[0] * X + M[3] * Y + M[6] * Z, M[1] * X + M[4] * Y + M[7] * Z, M[2] * X + M[5] * Y + M[8] * Z) : g.d(X, Y, Z)) * ms; };
      const fg = p.type === "net" && p.foto && NET.get(p.fil), fm = fg?.farver && ((X, Y, Z) => { // farven fra billederne, i filens egne mål
        if (tu) [X, Y, Z] = [tu[0] * X + tu[3] * Y + tu[6] * Z, tu[1] * X + tu[4] * Y + tu[7] * Z, tu[2] * X + tu[5] * Y + tu[8] * Z]; X = X / s[0] - off[0]; Y = Y / s[1] - off[1]; Z = Z / s[2] - off[2]; if (a) { const t = X * c + Y * sn; Y = Y * c - X * sn; X = t; } X = X * fx - at[0]; Y = Y * fy - at[1]; Z -= at[2]; if (M) [X, Y, Z] = [M[0] * X + M[3] * Y + M[6] * Z, M[1] * X + M[4] * Y + M[7] * Z, M[2] * X + M[5] * Y + M[8] * Z]; return farveVed(fg.farver, (X * fg.size[0]) / p.size[0], (Y * fg.size[1]) / p.size[1], (Z * fg.size[2]) / p.size[2]); });
      const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < 8; i++) { let x = i & 1 ? g.hi[0] : g.lo[0], y = i & 2 ? g.hi[1] : g.lo[1], z = i & 4 ? g.hi[2] : g.lo[2]; if (M) [x, y, z] = [M[0] * x + M[1] * y + M[2] * z, M[3] * x + M[4] * y + M[5] * z, M[6] * x + M[7] * y + M[8] * z]; x = (x + at[0]) * fx; y = (y + at[1]) * fy; z += at[2]; let q = [(x * c - y * sn + off[0]) * s[0], (x * sn + y * c + off[1]) * s[1], (z + off[2]) * s[2]]; if (tu) q = [tu[0] * q[0] + tu[1] * q[1] + tu[2] * q[2], tu[3] * q[0] + tu[4] * q[1] + tu[5] * q[2], tu[6] * q[0] + tu[7] * q[1] + tu[8] * q[2]]; for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], q[k]); hi[k] = Math.max(hi[k], q[k]); } }
      if (out.length < 1400) out.push({ d, lo, hi, cut: !!p.cut, blend: (p.blend || 0) * ms, color: p.color || "", ...(fm || mal ? { mal: fm || mal } : {}), idx, name: p.name || "", exact: [...(p.rot || []), ...(spec.turn || []), (a * 180) / Math.PI].every((v) => Math.abs(v / 90 - Math.round(v / 90)) < 1e-6) });
    }
  });
  if (spec.efter) out.push(...compile({ parts: spec.efter }, field).map((b) => ({ ...b, idx: -1 })));   // snit og stifthuller, målt på den færdige model
  return out;
}
/** Samlet afstand: dele lægges til (evt. blødt smeltet sammen) eller skæres fra i den rækkefølge, de står. */
export function dist(B, x, y, z) {
  let D = 1e9;
  for (const b of B) { const v = b.d(x, y, z); if (b.cut) { if (b.blend) { const h = Math.max(b.blend - Math.abs(D + v), 0) / b.blend; D = Math.max(D, -v) + h * h * b.blend * 0.25; } else if (-v > D) D = -v; } else if (b.blend && D < 1e8) { const h = Math.max(b.blend - Math.abs(D - v), 0) / b.blend; D = Math.min(D, v) - h * h * b.blend * 0.25; } else if (v < D) D = v; }
  return D;
}
export function boundsOf(B) { const A = B.filter((b) => !b.cut), lo = [0, 1, 2].map((i) => Math.min(...A.map((b) => b.lo[i]))), hi = [0, 1, 2].map((i) => Math.max(...A.map((b) => b.hi[i]))); return { lo, hi, size: hi.map((v, i) => v - lo[i]) }; }

/** Modellens rigtige yderkanter. Skrå dele måles efter, for deres kasse er større end dem selv. Ren funktion. */
export function tightBounds(B) {
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9], N = 13; for (const b of B) { if (b.cut) continue; if (b.exact) { for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], b.lo[k]); hi[k] = Math.max(hi[k], b.hi[k]); } continue; }
    for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) for (let m = 0; m <= N; m++) { const q = [b.lo[0] + ((b.hi[0] - b.lo[0]) * i) / N, b.lo[1] + ((b.hi[1] - b.lo[1]) * j) / N, b.lo[2] + ((b.hi[2] - b.lo[2]) * m) / N], v = -b.d(...q); if (v < 0) continue; for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], Math.max(b.lo[k], q[k] - v)); hi[k] = Math.max(hi[k], Math.min(b.hi[k], q[k] + v)); } } }
  return { lo, hi, size: hi.map((v, i) => v - lo[i]) };
}

/**
 * Dele, der svæver, rykkes hen, så de sidder fast – ellers falder printet fra hinanden. Returnerer { parts, moved }. Ren funktion.
 * Det AI'en oftest rammer forkert, er et par millimeters mellemrum.
 */
export function attach(spec, field) {
  const parts = spec.parts.map((p) => ({ ...p })), moved = [];
  for (let round = 0; round < 3; round++) {
    const B = compile({ ...spec, parts, s: undefined, turn: undefined }, field).filter((b) => !b.cut); if (B.length < 2) break;
    const n = B.length, top = Array.from({ length: n }, (_, i) => i), find = (i) => (top[i] === i ? i : (top[i] = find(top[i]))), pts = B.map((b) => { const o = [], N = 7; for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) for (let k = 0; k <= N; k++) { const q = [b.lo[0] + ((b.hi[0] - b.lo[0]) * i) / N, b.lo[1] + ((b.hi[1] - b.lo[1]) * j) / N, b.lo[2] + ((b.hi[2] - b.lo[2]) * k) / N]; if (b.d(...q) <= 0.01) o.push(q); } if (!o.length) o.push([0, 1, 2].map((i) => (b.lo[i] + b.hi[i]) / 2)); return o; });
    // to dele hænger sammen, når et punkt i den ene er inde i (eller næsten ved) den anden
    const gap = (i, j) => { let g = Infinity, at = null, from = null; for (const [a, b, sw] of [[i, j, 1], [j, i, -1]]) for (const q of pts[a]) { let v = B[b].d(...q); if (v < g) { g = v; at = q; from = [b, sw]; } } return [g, at, from]; };
    const far = (i, j) => [0, 1, 2].some((k) => B[i].lo[k] > B[j].hi[k] + 0.2 || B[j].lo[k] > B[i].hi[k] + 0.2);
    const near = (i, j) => { // gå fra det nærmeste punkt mod overfladen begge veje
      let [g, q, f] = gap(i, j); if (g <= 0.05) return 0; const A = B[f[0] === j ? i : j], C = B[f[0]]; q = [...q]; for (let k = 0; k < 40; k++) { const v = C.d(...q); if (v <= 0.05) return 0; const G = grad([C], ...q), st = Math.min(v, Math.max(0.05, -A.d(...q))); if (-A.d(...q) < 0.04) break; for (let m = 0; m < 3; m++) q[m] -= G[m] * st; } return C.d(...q); };
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) if (find(i) !== find(j) && !far(i, j) && near(i, j) <= 0.12) top[find(i)] = find(j);
    const size = new Map(); B.forEach((b, i) => size.set(find(i), (size.get(find(i)) || 0) + (b.hi[0] - b.lo[0]) * (b.hi[1] - b.lo[1]) * (b.hi[2] - b.lo[2]))); if (size.size < 2) break;
    const main = [...size].sort((a, b) => b[1] - a[1])[0][0], done = new Set(); let any = false;
    for (const root of size.keys()) {
      if (root === main) continue; const mine = B.map((b, i) => i).filter((i) => find(i) === root), idx = new Set(mine.map((i) => B[i].idx)); if ([...idx].some((i) => done.has(i))) continue;
      const rest = B.filter((_, i) => find(i) === main); let g = Infinity, at = null, who = null; for (const i of mine) for (const q of pts[i]) { const v = dist(rest.map((b) => ({ ...b, blend: 0 })), ...q); if (v < g) { g = v; at = q; who = B[i]; } } if (!at || !(g > 0)) continue;
      const G = grad(rest, ...at), inside = Math.max(0, -who.d(...at)), step = Math.max(0.2, g - inside * 0.5) + Math.min(0.8, inside + 0.3); let mv = G.map((v) => -v * step); const b0 = who, pr = parts[b0.idx]; if (pr.mirror || pr.copies) { const q = at, orig = B.find((b) => b.idx === b0.idx); if (orig !== b0) { mv = [Math.sign(orig.lo[0] + orig.hi[0]) === Math.sign(q[0]) ? mv[0] : -mv[0], mv[1], mv[2]]; } }
      for (const i of idx) { done.add(i); const p = parts[i]; if (p.type === "pill" && !p.at) { p.a = p.a.map((v, k) => v + mv[k]); p.b = p.b.map((v, k) => v + mv[k]); } else p.at = (p.at || [0, 0, 0]).map((v, k) => v + mv[k]); moved.push(p.name || p.type); any = true; }
    }
    if (!any) break;
  }
  return { parts, moved: [...new Set(moved)] };
}
function grad(B, x, y, z, e = 0.02) { const a = dist(B, x + e, y, z) - dist(B, x - e, y, z), b = dist(B, x, y + e, z) - dist(B, x, y - e, z), c = dist(B, x, y, z + e) - dist(B, x, y, z - e), l = L3(a, b, c) || 1; return [a / l, b / l, c / l]; }

/**
 * Hele modellen som ét lukket net. res = felter på den længste led. → { pos:Float32Array, tri:Uint32Array, col:[farve pr. trekant], size, lo, hi, flat }
 * Metode: "dual contouring" – ét punkt pr. felt, lagt hvor fladerne mødes, så kanter er skarpe og nettet altid er lukket. Ren funktion.
 */
export function meshForm(spec, { res = 96, field, bed = !spec.efter, ao = false, loft = 9e6, color = "#8fb7d6" } = {}) {
  if (spec.led) return ledForm(spec, { res, field, ao, loft, color });
  const B = compile(spec, field); if (!B.some((b) => !b.cut)) return null;
  const bb = boundsOf(B), big = Math.max(...bb.size, 1), bl = Math.max(0, ...B.map((b) => b.blend)) * 0.3; let h = big / res; const vol = ((bb.size[0] + 4 * h) * (bb.size[1] + 4 * h) * (bb.size[2] + 4 * h)) / h ** 3; if (vol > loft) h *= Math.cbrt(vol / loft);
  const lo = bb.lo.map((v) => v - bl - 2.37 * h), N = bb.size.map((v) => Math.ceil((v + 2 * bl) / h) + 6), [nx, ny, nz] = N, sx = 1, sy = nx, sz = nx * ny, V = new Float32Array(nx * ny * nz), K = 8, bx = Math.ceil(nx / K), by = Math.ceil(ny / K), bz = Math.ceil(nz / K), lists = new Array(bx * by * bz), R = ((K + 2) / 2) * h * Math.sqrt(3) * 1.15;
  // flad bund: rører modellen kun pladen i et punkt, skæres et par tiendedele af, så den kan stå
  let floor = null, tabt = 0; const run = () => {
    for (let k = 0; k < bz; k++) for (let j = 0; j < by; j++) for (let i = 0; i < bx; i++) {
      const cx = lo[0] + (i * K + (K - 1) / 2) * h, cy = lo[1] + (j * K + (K - 1) / 2) * h, cz = lo[2] + (k * K + (K - 1) / 2) * h; let D = dist(B, cx, cy, cz); if (floor !== null) D = Math.max(D, floor - cz);
      const x1 = Math.min(nx, (i + 1) * K), y1 = Math.min(ny, (j + 1) * K), z1 = Math.min(nz, (k + 1) * K);
      if (Math.abs(D) > R) { lists[i + bx * (j + by * k)] = null; const v = D; for (let z = k * K; z < z1; z++) for (let y = j * K; y < y1; y++) V.fill(v, i * K + sy * y + sz * z, x1 + sy * y + sz * z); continue; }
      const L = B.filter((b) => b.d(cx, cy, cz) < 3 * R + b.blend); lists[i + bx * (j + by * k)] = L;
      for (let z = k * K; z < z1; z++) for (let y = j * K; y < y1; y++) for (let x = i * K; x < x1; x++) { const wz = lo[2] + z * h; let v = dist(L, lo[0] + x * h, lo[1] + y * h, wz); if (floor !== null && floor - wz > v) v = floor - wz; V[x + sy * y + sz * z] = v === 0 ? -1e-6 : v; }
    }
  };
  run();
  if (bed) { // hvor lavt når den, og hvor meget rører pladen?
    let z0 = -1, cnt = 0; const layer = (z) => { let c = 0; for (let q = z * sz; q < (z + 1) * sz; q++) if (V[q] < 0) c++; return c; }; for (let z = 0; z < nz && z0 < 0; z++) if ((cnt = layer(z))) z0 = z;
    if (z0 >= 0) { let foot = 0; for (let z = z0; z < Math.min(nz, z0 + Math.ceil(nz * 0.5)); z++) foot = Math.max(foot, layer(z)); let real = lo[2] + z0 * h; for (let s = 0; s < 8; s++) { const t = real - (h / 2 ** (s + 1)); let hit = false; for (let q = 0; q < sz && !hit; q++) if (V[z0 * sz + q] < 0 && dist(B, lo[0] + (q % nx) * h, lo[1] + Math.floor(q / nx) * h, t) < 0) hit = true; if (hit) real = t; } const next = layer(Math.min(nz - 1, z0 + Math.max(1, Math.round((bb.size[2] * 0.012) / h)))); if (cnt < foot * 0.06 && next > cnt * 1.3) { floor = real + Math.max(0.35, bb.size[2] * 0.014); tabt = floor - real; run(); } }
  }
  const E = (L, x, y, z) => { const v = dist(L, x, y, z); return floor !== null && floor - z > v ? floor - z : v; };
  const listAt = (x, y, z) => lists[(x >> 3) + bx * ((y >> 3) + by * (z >> 3))];
  // hvor skærer nettets kanter overfladen – og hvilken vej vender den der?
  const cell = new Map(), quads = [], e = h * 0.02;
  const addTo = (id, p, n) => { let c = cell.get(id); if (!c) cell.set(id, (c = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])); c[0] += n[0] * n[0]; c[1] += n[0] * n[1]; c[2] += n[0] * n[2]; c[3] += n[1] * n[1]; c[4] += n[1] * n[2]; c[5] += n[2] * n[2]; const b = n[0] * p[0] + n[1] * p[1] + n[2] * p[2]; c[6] += n[0] * b; c[7] += n[1] * b; c[8] += n[2] * b; c[9] += p[0]; c[10] += p[1]; c[11] += p[2]; c[12]++; };
  for (let z = 1; z < nz - 1; z++) for (let y = 1; y < ny - 1; y++) { let q = 1 + sy * y + sz * z; for (let x = 1; x < nx - 1; x++, q++) {
    const a = V[q], neg = a < 0;
    for (let ax = 0; ax < 3; ax++) {
      const st = ax === 0 ? sx : ax === 1 ? sy : sz, b = V[q + st]; if (b < 0 === neg) continue;
      const L = listAt(x, y, z) || listAt(x + (ax === 0), y + (ax === 1), z + (ax === 2)) || B, P0 = [lo[0] + x * h, lo[1] + y * h, lo[2] + z * h]; let t0 = 0, t1 = 1, f0 = a, f1 = b, t = 0.5, p = null;
      for (let s = 0; s < 4; s++) { t = s < 2 ? t0 + ((t1 - t0) * f0) / (f0 - f1) : (t0 + t1) / 2; if (!(t > t0 && t < t1)) t = (t0 + t1) / 2; p = [P0[0], P0[1], P0[2]]; p[ax] += t * h; const f = E(L, ...p); if (Math.abs(f) < h * 2e-3) break; if (f < 0 === f0 < 0) { t0 = t; f0 = f; } else { t1 = t; f1 = f; } }
      let g0 = E(L, p[0] + e, p[1], p[2]) - E(L, p[0] - e, p[1], p[2]), g1 = E(L, p[0], p[1] + e, p[2]) - E(L, p[0], p[1] - e, p[2]), g2 = E(L, p[0], p[1], p[2] + e) - E(L, p[0], p[1], p[2] - e); const l = L3(g0, g1, g2) || 1, n = [g0 / l, g1 / l, g2 / l];
      const u = ax === 0 ? sy : ax === 1 ? sz : sx, w = ax === 0 ? sz : ax === 1 ? sx : sy, c = [q, q - u, q - u - w, q - w]; for (const id of c) addTo(id, p, n); if (neg) quads.push(c[0], c[1], c[2], c[3]); else quads.push(c[3], c[2], c[1], c[0]);
    } } }
  if (!quads.length) return null;
  const pos = new Float32Array(cell.size * 3), ix = new Map(); let n = 0;
  for (const [id, c] of cell) {
    const k = c[12], m = [c[9] / k, c[10] / k, c[11] / k], la = 0.04 * k, A = c[0] + la, Bb = c[1], C = c[2], D = c[3] + la, F = c[4], G = c[5] + la, r0 = c[6] + la * m[0], r1 = c[7] + la * m[1], r2 = c[8] + la * m[2], det = A * (D * G - F * F) - Bb * (Bb * G - F * C) + C * (Bb * F - D * C); let p = m;
    if (Math.abs(det) > 1e-12) p = [(r0 * (D * G - F * F) - Bb * (r1 * G - F * r2) + C * (r1 * F - D * r2)) / det, (A * (r1 * G - F * r2) - r0 * (Bb * G - F * C) + C * (Bb * r2 - r1 * C)) / det, (A * (D * r2 - r1 * F) - Bb * (Bb * r2 - r1 * C) + r0 * (Bb * F - D * C)) / det];
    const i0 = id % nx, j0 = Math.floor(id / nx) % ny, k0 = Math.floor(id / sz), base = [lo[0] + i0 * h, lo[1] + j0 * h, lo[2] + k0 * h]; for (let a = 0; a < 3; a++) pos[n * 3 + a] = Math.max(base[a] + 0.01 * h, Math.min(base[a] + 0.99 * h, p[a])); ix.set(id, n++);
  }
  const Q = quads.length / 4, tri = new Uint32Array(Q * 6), d2 = (a, b) => (pos[a * 3] - pos[b * 3]) ** 2 + (pos[a * 3 + 1] - pos[b * 3 + 1]) ** 2 + (pos[a * 3 + 2] - pos[b * 3 + 2]) ** 2;
  for (let i = 0; i < Q; i++) { const [a, b, c, d] = [ix.get(quads[i * 4]), ix.get(quads[i * 4 + 1]), ix.get(quads[i * 4 + 2]), ix.get(quads[i * 4 + 3])]; tri.set(d2(a, c) <= d2(b, d) ? [a, b, c, a, c, d] : [a, b, d, b, c, d], i * 6); }
  // farven kommer fra den del, der er tættest på
  const T = tri.length / 3, col = new Array(T), own = new Int16Array(T).fill(-1);   // own = nummeret på den del, trekanten hører til
  for (let i = 0; i < T; i++) { const [a, b, c] = [tri[i * 3] * 3, tri[i * 3 + 1] * 3, tri[i * 3 + 2] * 3], x = (pos[a] + pos[b] + pos[c]) / 3, y = (pos[a + 1] + pos[b + 1] + pos[c + 1]) / 3, z = (pos[a + 2] + pos[b + 2] + pos[c + 2]) / 3, near = (listAt(Math.floor((x - lo[0]) / h), Math.floor((y - lo[1]) / h), Math.floor((z - lo[2]) / h)) || B); let m = Infinity, w = null; for (const q of near) { if (q.cut) continue; const v = Math.abs(q.d(x, y, z)); if (v < m - 1e-4) { m = v; w = q; } } for (const q of near) { if (!q.cut || !q.color) continue; const v = Math.abs(q.d(x, y, z)); if (v < m - h * 0.25) { m = v; w = q; } } col[i] = w?.mal && !w.cut ? w.mal(x, y, z) : w?.color || color; own[i] = w ? w.idx : -1; }
  let skygge = null; if (ao) { // kroge og fuger bliver mørkere, så detaljerne kan ses: hvor langt er der til noget andet, lige uden for fladen?
    skygge = new Float32Array(n).fill(1); const N0 = new Float32Array(n * 3); for (let i = 0; i < tri.length; i += 3) { const a = tri[i] * 3, b = tri[i + 1] * 3, c = tri[i + 2] * 3, ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2], X = uy * vz - uz * vy, Y = uz * vx - ux * vz, Z = ux * vy - uy * vx; for (const q of [a, b, c]) { N0[q] += X; N0[q + 1] += Y; N0[q + 2] += Z; } }
    const S = [big * 0.007, big * 0.02, big * 0.045]; for (let i = 0; i < n; i++) { const o = i * 3, l = L3(N0[o], N0[o + 1], N0[o + 2]) || 1, L = listAt(Math.floor((pos[o] - lo[0]) / h), Math.floor((pos[o + 1] - lo[1]) / h), Math.floor((pos[o + 2] - lo[2]) / h)) || B; let m = 0; for (let k = 0; k < 3; k++) { const s = S[k], v = dist(L, pos[o] + (N0[o] / l) * s, pos[o + 1] + (N0[o + 1] / l) * s, pos[o + 2] + (N0[o + 2] / l) * s); m += Math.max(0, Math.min(1, 1 - v / (s * 0.62))) * [0.42, 0.33, 0.25][k]; } skygge[i] = 1 - 0.72 * m; }
  }
  let L0 = [Infinity, Infinity, Infinity], H0 = [-Infinity, -Infinity, -Infinity]; for (let i = 0; i < pos.length; i++) { const k = i % 3; if (pos[i] < L0[k]) L0[k] = pos[i]; if (pos[i] > H0[k]) H0[k] = pos[i]; }
  { // står på pladen: bunden gøres helt plan (beregningen kan ramme nogle hundrededele ved siden af i kanten)
    const low = []; for (let i = 2; i < pos.length; i += 3) if (pos[i] < L0[2] + 0.4 * h) low.push(pos[i]); low.sort((a, b) => a - b); const z0 = low[low.length >> 1]; L0[2] = z0; for (let i = 2; i < pos.length; i += 3) { const z = pos[i] - z0; pos[i] = z < 0.4 * h ? 0 : z; }
    if (tabt) { const H = H0[2] - z0, k = (H + tabt) / H; for (let i = 2; i < pos.length; i += 3) pos[i] *= k; H0[2] = z0 + H * k; }   // højden, der blev sagt, holder
  }
  const mx = (L0[0] + H0[0]) / 2, my = (L0[1] + H0[1]) / 2; for (let i = 0; i < pos.length; i += 3) { pos[i] -= mx; pos[i + 1] -= my; }
  return { pos, tri, col, own, ...(skygge ? { skygge } : {}), size: H0.map((v, i) => v - L0[i]), flat: floor !== null, shift: [mx, my, L0[2]], h };
}

/** Små afskårne stumper væk (en finnespids, der blev skåret af): kun det største stykke og andre store stykker bliver. */
function udenKrummer(m) {
  const n = m.pos.length / 3, top = new Int32Array(n).map((_, i) => i), find = (i) => { while (top[i] !== i) i = top[i] = top[top[i]]; return i; }; for (let i = 0; i < m.tri.length; i += 3) { const a = find(m.tri[i]); top[find(m.tri[i + 1])] = a; top[find(m.tri[i + 2])] = a; } const S = new Map(); for (let v = 0; v < n; v++) { const r = find(v); S.set(r, (S.get(r) || 0) + 1); } const stor = Math.max(...S.values()); if (S.size === 1) return m;
  const ok = (r) => S.get(r) > stor * 0.25, ny = new Int32Array(n).fill(-1), pos = [], sk = [], tri = [], own = [], col = []; for (let v = 0; v < n; v++) if (ok(find(v))) { ny[v] = pos.length / 3; pos.push(m.pos[v * 3], m.pos[v * 3 + 1], m.pos[v * 3 + 2]); if (m.skygge) sk.push(m.skygge[v]); } for (let t = 0; t < m.tri.length; t += 3) if (ny[m.tri[t]] >= 0) { tri.push(ny[m.tri[t]], ny[m.tri[t + 1]], ny[m.tri[t + 2]]); own.push(m.own[t / 3]); col.push(m.col[t / 3]); } return { ...m, pos, tri, own, col, ...(m.skygge ? { skygge: sk } : {}) };
}
/** Hvor sidder leddene i en leddelt model (spec.led)? Regnes om, når modellen bliver rettet. */
const LED = new WeakMap(); function ledAf(spec, field) {
  const key = JSON.stringify([spec.s, spec.turn, spec.led]), g = LED.get(spec.parts); if (g?.key === key) return g.D; const hel = { ...spec, led: undefined }, m = meshForm(hel, { res: 56, field }); if (!m) return null; const B = compile(hel, field), W = new Map(); for (let i = 0; i < m.col.length; i++) W.set(m.col[i], (W.get(m.col[i]) || 0) + 1);
  const D = leddel((x, y, z) => dist(B, x, y, z), [m.shift[0] - m.size[0] / 2, m.shift[1] - m.size[1] / 2, m.shift[2]], m.size, { ax: spec.led.ax ?? null, led: spec.led.n || 0, farve: [...W].sort((a, b) => b[1] - a[1])[0][0] }); LED.set(spec.parts, { key, D }); return D;
}
/** Leddelt: hvert led formes for sig, så mellemrummene er præcise, og stykkerne er helt adskilt i filen. m.led = leddene, eller null når modellen er for tynd. */
function ledForm(spec, o) {
  const D = ledAf(spec, o.field), hel = { ...spec, led: undefined }; if (!D) { const m = meshForm(hel, o); return m && Object.assign(m, { led: null }); }
  const L = []; for (let i = 0; i < D.n; i++) { const m = meshForm({ ...hel, efter: [...(spec.efter || []), ...ledSnit(D, i)] }, { ...o, bed: false }); if (m) L.push(udenKrummer(m)); } if (!L.length) return null; const np = L.reduce((a, m) => a + m.pos.length, 0), nt = L.reduce((a, m) => a + m.tri.length, 0), pos = new Float32Array(np), tri = new Uint32Array(nt), own = new Int16Array(nt / 3), skygge = o.ao ? new Float32Array(np / 3) : null, col = []; let a = 0, b = 0, lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const m of L) { for (let i = 0; i < m.pos.length; i++) { const v = m.pos[i] + m.shift[i % 3]; pos[a + i] = v; if (v < lo[i % 3]) lo[i % 3] = v; if (v > hi[i % 3]) hi[i % 3] = v; } for (let i = 0; i < m.tri.length; i++) tri[b + i] = m.tri[i] + a / 3; own.set(m.own, b / 3); if (skygge) skygge.set(m.skygge, a / 3); for (const c of m.col) col.push(c); a += m.pos.length; b += m.tri.length; }
  const shift = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, lo[2]]; for (let i = 0; i < np; i++) pos[i] -= shift[i % 3]; return { pos, tri, col, own, ...(skygge ? { skygge } : {}), size: hi.map((v, i) => v - lo[i]), flat: false, shift, h: L[0].h, led: { ax: D.ax, n: D.n, punkter: D.punkter, luft: D.luft, vinkel: D.vinkel } };
}

// ---------- Kan den printes? ----------
export const GRAMS = { PLA: 1.24, PETG: 1.27, TPU: 1.21, ABS: 1.04 };
/** Rumfang, løse stykker, åbne kanter, overhæng, fod på pladen, vægt og tid. Ren funktion. */
export function checkForm(m, { material = "PLA", infill = 0.15, bed = 256 } = {}) {
  const { pos, tri, size } = m, n = pos.length / 3, T = tri.length / 3, top = new Int32Array(n).map((_, i) => i), find = (i) => { while (top[i] !== i) i = top[i] = top[top[i]]; return i; }, vol = new Map(), edges = new Map(); let area = 0, over = 0, foot = 0, sx = 0, sy = 0; const fb = [1e9, 1e9, -1e9, -1e9];
  for (let i = 0; i < T; i++) { const a = find(tri[i * 3]), b = find(tri[i * 3 + 1]); top[a] = b; top[find(tri[i * 3 + 2])] = find(b); }
  for (let i = 0; i < T; i++) {
    const v = [tri[i * 3], tri[i * 3 + 1], tri[i * 3 + 2]], [p, q, r] = v.map((k) => [pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]]), u = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], w = [r[0] - p[0], r[1] - p[1], r[2] - p[2]], c = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], A = L3(...c) / 2, root = find(v[0]);
    vol.set(root, (vol.get(root) || 0) + (p[0] * (q[1] * r[2] - q[2] * r[1]) - p[1] * (q[0] * r[2] - q[2] * r[0]) + p[2] * (q[0] * r[1] - q[1] * r[0])) / 6); area += A; { const t = p[0] * c[0] / 2 + p[1] * c[1] / 2 + p[2] * c[2] / 2; sx += t * (p[0] + q[0] + r[0]) / 4 / 3; sy += t * (p[1] + q[1] + r[1]) / 4 / 3; } const z = Math.max(p[2], q[2], r[2]); if (z < 0.12 * m.h + 0.05) { foot += A; for (const o of [p, q, r]) { fb[0] = Math.min(fb[0], o[0]); fb[1] = Math.min(fb[1], o[1]); fb[2] = Math.max(fb[2], o[0]); fb[3] = Math.max(fb[3], o[1]); } } else if (A && c[2] / (2 * A) < -0.72 && Math.min(p[2], q[2], r[2]) > 0.5) over += A;
    for (let k = 0; k < 3; k++) { const a = v[k], b = v[(k + 1) % 3], key = a < b ? a * n + b : b * n + a; edges.set(key, (edges.get(key) || 0) + (a < b ? 1 : -1)); }
  }
  let open = 0; for (const x of edges.values()) if (x) open++;
  const V = [...vol.values()], total = V.reduce((a, b) => a + b, 0), pieces = V.filter((x) => x > total * 2e-3 && x > 0.5).length, cm3 = total / 1000, shell = Math.min(cm3, (area * 0.9) / 1000), gram = (shell + (cm3 - shell) * infill) * (GRAMS[material] || 1.24);
  return { cm3: +cm3.toFixed(1), gram: Math.max(1, Math.round(gram)), minutes: Math.max(5, Math.round((gram / 16) * 60 + size[2] * 0.35 + 6)), pieces, open, support: over > area * 0.035 && over > 40, foot: +foot.toFixed(1), stands: foot > 3 && sx / total > fb[0] + 0.5 && sx / total < fb[2] - 0.5 && sy / total > fb[1] + 0.5 && sy / total < fb[3] - 0.5, brim: foot < 60 && size[2] > 25, fits: size.every((v) => v <= bed), size: size.map((v) => +v.toFixed(1)), tris: T };
}
/** Nettet som løse trekanter (til STL via print3d-geo). Ren funktion. */
export const loose = (m) => { const t = new Array(m.tri.length * 3); for (let i = 0; i < m.tri.length; i++) for (let k = 0; k < 3; k++) t[i * 3 + k] = m.pos[m.tri[i] * 3 + k]; return { tris: t }; };
const xml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
/** Filerne i en 3MF: mål i mm og farver pr. del – det format, Bambu Studio, PrusaSlicer og Cura helst vil have. Ren funktion. → [{ name, data }] */
export function threeMF(m, title = "Jarvis") {
  const cols = [...new Set(m.col)], ci = new Map(cols.map((c, i) => [c, i])), v = [], t = []; for (let i = 0; i < m.pos.length; i += 3) v.push(`<vertex x="${+m.pos[i].toFixed(3)}" y="${+m.pos[i + 1].toFixed(3)}" z="${+m.pos[i + 2].toFixed(3)}"/>`); for (let i = 0; i < m.tri.length; i += 3) t.push(`<triangle v1="${m.tri[i]}" v2="${m.tri[i + 1]}" v3="${m.tri[i + 2]}" pid="1" p1="${ci.get(m.col[i / 3])}"/>`);
  return [{ name: "[Content_Types].xml", data: '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>' },
    { name: "_rels/.rels", data: '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>' },
    { name: "3D/3dmodel.model", data: `<?xml version="1.0" encoding="UTF-8"?><model unit="millimeter" xml:lang="da" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><metadata name="Title">${xml(title)}</metadata><metadata name="Application">Jarvis</metadata><resources><basematerials id="1">${cols.map((c, i) => `<base name="Farve ${i + 1}" displaycolor="${c.toUpperCase()}FF"/>`).join("")}</basematerials><object id="2" type="model" pid="1" pindex="0"><mesh><vertices>${v.join("")}</vertices><triangles>${t.join("")}</triangles></mesh></object></resources><build><item objectid="2"/></build></model>` }];
}
