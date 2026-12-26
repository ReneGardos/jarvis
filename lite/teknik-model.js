// TEKNIK – måltegning og 3D-model bygget af målene fra manualen. Rene funktioner (testes i node).
// Ydre mål kommer fra dokumentationen (eller er målt af brugeren) og står med kilde. Delenes plads og størrelse er et skøn og tegnes stiplet.
// Arket er Engineering Labs Ark, så SVG, PDF og DXF laves af de samme streger.
import { Ark } from "./lab-tegn.js";
import { KNOW, bounds } from "./teknik.js";

export const DIM = { width: "Bredde", height: "Højde", depth: "Dybde", diameter: "Diameter", length: "Længde" };
const mm = (v) => (+(+v).toFixed(1)).toLocaleString("da-DK");

/** Ydre mål i mm som [x = bredde, y = dybde, z = højde]. null, hvis der mangler mål. */
export function outer(geo) {
  const v = (k) => geo?.dims?.[k]?.mm;
  if (geo?.form === "cylinder" && v("diameter") && (v("length") || v("height"))) return v("length") ? { cyl: "x", size: [v("length"), v("diameter"), v("diameter")], keys: ["length", "diameter", "diameter"] } : { cyl: "z", size: [v("diameter"), v("diameter"), v("height")], keys: ["diameter", "diameter", "height"] };
  return v("width") && v("height") && v("depth") ? { cyl: "", size: [v("width"), v("depth"), v("height")], keys: ["width", "depth", "height"] } : null;
}
export const missing = (geo) => (geo?.form === "cylinder" ? ["diameter", "length"] : ["width", "height", "depth"]).filter((k) => !geo?.dims?.[k]);

const ZONE = { front: [0.5, 0.2, 0.5], bag: [0.5, 0.8, 0.5], top: [0.5, 0.5, 0.82], bund: [0.5, 0.5, 0.18], venstre: [0.2, 0.5, 0.5], hoejre: [0.8, 0.5, 0.5], midt: [0.5, 0.5, 0.5] };
/** Delene som kasser inde i tingen: [{ name, shape, lo, hi }]. Flere dele samme sted fordeles ved siden af hinanden. Et skøn, ikke en opmåling. */
export function place(geo, O = outer(geo)) {
  if (!O) return [];
  const groups = {}; for (const p of geo.parts || []) (groups[p.zone] ||= []).push(p);
  return (geo.parts || []).map((p) => {
    const g = groups[p.zone], i = g.indexOf(p), ax = /venstre|hoejre/.test(p.zone) ? 1 : 0, a = [...(ZONE[p.zone] || ZONE.midt)], f = Math.max(0.1, Math.min(0.5, p.share || 0.2));
    const s = O.size.map((d) => d * f); if (g.length > 1) { a[ax] = (i + 1) / (g.length + 1); s[ax] = Math.min(s[ax], (O.size[ax] * 0.8) / g.length); }
    if (p.shape === "cylinder") s[0] = s[2] = Math.min(s[0], s[2]);
    const c = a.map((t, k) => Math.max(s[k] / 2, Math.min(O.size[k] - s[k] / 2, t * O.size[k])));
    return { name: p.name, shape: p.shape, lo: c.map((x, k) => x - s[k] / 2), hi: c.map((x, k) => x + s[k] / 2) };
  });
}

// ---------------- 3D ----------------
export function boxTris(lo, hi) {
  const P = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => [i & 1 ? hi[0] : lo[0], i & 2 ? hi[1] : lo[1], i & 4 ? hi[2] : lo[2]]);
  return Float32Array.from([[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]].flatMap((q) => [q[0], q[1], q[2], q[0], q[2], q[3]]).flatMap((i) => P[i]));
}
/** Cylinder mellem lo og hi langs aksen (0 = x, 1 = y, 2 = z). caps = false giver et åbent rør. */
export function cylTris(lo, hi, axis = 1, caps = true, n = 28) {
  const [u, w] = [0, 1, 2].filter((k) => k !== axis), c = [(lo[u] + hi[u]) / 2, (lo[w] + hi[w]) / 2], r = [(hi[u] - lo[u]) / 2, (hi[w] - lo[w]) / 2], out = [];
  const pt = (i, end) => { const t = (i / n) * 2 * Math.PI, p = [0, 0, 0]; p[axis] = end ? hi[axis] : lo[axis]; p[u] = c[0] + r[0] * Math.cos(t); p[w] = c[1] + r[1] * Math.sin(t); return p; };
  const mid = (end) => { const p = [0, 0, 0]; p[axis] = end ? hi[axis] : lo[axis]; p[u] = c[0]; p[w] = c[1]; return p; };
  for (let i = 0; i < n; i++) { out.push(...pt(i, 0), ...pt(i + 1, 0), ...pt(i + 1, 1), ...pt(i, 0), ...pt(i + 1, 1), ...pt(i, 1)); if (caps) out.push(...mid(0), ...pt(i + 1, 0), ...pt(i, 0), ...mid(1), ...pt(i, 1), ...pt(i + 1, 1)); }
  return Float32Array.from(out);
}
/** Dele til 3D-visningen (samme form som modelParts i teknik.js). Yderformen er en ramme, så man kan se ind. */
export function build3d(geo) {
  const O = outer(geo); if (!O) return [];
  const [W, D, H] = O.size, t = Math.max(W, D, H) * 0.012, inner = place(geo, O), bars = [];
  if (O.cyl) bars.push(cylTris([0, 0, 0], O.size, O.cyl === "x" ? 0 : 2, !inner.length));
  else for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { bars.push(boxTris([0, a * (D - t), b * (H - t)], [W, a * (D - t) + t, b * (H - t) + t]), boxTris([a * (W - t), 0, b * (H - t)], [a * (W - t) + t, D, b * (H - t) + t]), boxTris([a * (W - t), b * (D - t), 0], [a * (W - t) + t, b * (D - t) + t, H])); }
  const frame = new Float32Array(bars.reduce((n, b) => n + b.length, 0)); let o = 0; for (const b of bars) { frame.set(b, o); o += b.length; }
  return [{ name: "Ydre mål", tris: frame, sure: true }, ...inner.map((p) => ({ name: p.name, tris: p.shape === "cylinder" ? cylTris(p.lo, p.hi, 1) : boxTris(p.lo, p.hi), sure: false }))].map((p) => ({ ...p, ...bounds(p.tris) }));
}
/** Binær STL i mm (til 3D-print eller et CAD-program). */
export function stl(parts) {
  const n = parts.reduce((s, p) => s + p.tris.length / 9, 0), buf = new ArrayBuffer(84 + n * 50), dv = new DataView(buf); dv.setUint32(80, n, true); let o = 84;
  for (const p of parts) for (let i = 0; i < p.tris.length; i += 9) { o += 12; for (let k = 0; k < 9; k++, o += 4) dv.setFloat32(o, p.tris[i + k], true); o += 2; }
  return buf;
}

// ---------------- måltegning ----------------
const SCALES = [5, 2, 1, 1 / 2, 1 / 5, 1 / 10, 1 / 20, 1 / 50, 1 / 100, 1 / 200];
export const scaleName = (k) => (k >= 1 ? `${+k.toFixed(2)}:1` : `1:${Math.round(1 / k)}`);
/** Måltegning på A3: set forfra, fra siden og oppefra (europæisk projektion). null, hvis der mangler mål. → { ark, scale } */
export function sheet(geo, meta = {}) {
  const O = outer(geo); if (!O) return null;
  const [W, D, H] = O.size, gap = 34, fit = Math.min((236 - gap) / (W + D), (228 - gap) / (H + D)), k = SCALES.find((s) => s <= fit) || fit, A = new Ark("A3", "Måltegning");
  const x0 = 48, y0 = 44, sx = x0 + W * k + gap, ty = y0 + H * k + gap, user = Object.values(geo.dims).some((d) => d.status === "user"), parts = place(geo, O);
  const val = (key) => `${mm(geo.dims[key].mm)}${geo.dims[key].status === "user" ? " *" : ""}`;
  const ring = (cx, cy, rx, ry, lag) => A.linje(Array.from({ length: 49 }, (_, i) => [cx + rx * Math.cos((i / 48) * 2 * Math.PI), cy + ry * Math.sin((i / 48) * 2 * Math.PI)]), lag);
  const dimH = (xa, xb, y, t) => { A.linje([[xa, y + 6], [xa, y - 2]], "maal").linje([[xb, y + 6], [xb, y - 2]], "maal").linje([[xa, y], [xb, y]], "maal").linje([[xa - 1, y + 1], [xa + 1, y - 1]], "maal").linje([[xb - 1, y + 1], [xb + 1, y - 1]], "maal").tekst(t, (xa + xb) / 2, y - 1.4, 3.2, { anker: "middle" }); };
  const dimV = (x, ya, yb, t) => { A.linje([[x + 6, ya], [x - 2, ya]], "maal").linje([[x + 6, yb], [x - 2, yb]], "maal").linje([[x, ya], [x, yb]], "maal").linje([[x - 1, ya + 1], [x + 1, ya - 1]], "maal").linje([[x - 1, yb + 1], [x + 1, yb - 1]], "maal").tekst(t, x - 1.4, (ya + yb) / 2, 3.2, { anker: "middle", v: -90 }); };
  // u, v = hvilke akser visningen viser; z vender opad på papiret
  const view = (X, Y, u, v, name, round) => {
    const w = O.size[u] * k, h = O.size[v] * k, py = (z) => (v === 2 ? Y + h - z * k : Y + z * k);
    if (round) { ring(X + w / 2, Y + h / 2, w / 2, h / 2, "synlig"); A.linje([[X - 3, Y + h / 2], [X + w + 3, Y + h / 2]], "center").linje([[X + w / 2, Y - 3], [X + w / 2, Y + h + 3]], "center"); } else A.boks(X, Y, w, h, "synlig");
    if (O.cyl && !round) { const along = (O.cyl === "x" ? 0 : 2) === u; A.linje(along ? [[X - 3, Y + h / 2], [X + w + 3, Y + h / 2]] : [[X + w / 2, Y - 3], [X + w / 2, Y + h + 3]], "center"); }
    parts.forEach((p, i) => { const a = [X + p.lo[u] * k, py(p.lo[v])], b = [X + p.hi[u] * k, py(p.hi[v])], cx = (a[0] + b[0]) / 2, cy = (a[1] + b[1]) / 2;
      if (p.shape === "cylinder" && u !== 1 && v !== 1) ring(cx, cy, Math.abs(b[0] - a[0]) / 2, Math.abs(b[1] - a[1]) / 2, "skjult"); else A.linje([a, [b[0], a[1]], b, [a[0], b[1]], a], "skjult");
      A.tekst(i + 1, cx, cy + 1, 2.6, { anker: "middle" }); });
    A.tekst(name, X + w / 2, Y + h + 6, 2.6, { anker: "middle" }); return [w, h];
  };
  A.boks(10, 10, A.w - 20, A.h - 20);
  const [fw, fh] = view(x0, y0, 0, 2, "Set forfra", false), [sw] = view(sx, y0, 1, 2, "Set fra siden", O.cyl === "x"), [, th] = view(x0, ty, 0, 1, "Set oppefra", O.cyl === "z");
  dimH(x0, x0 + fw, y0 - 9, val(O.keys[0])); dimV(x0 - 9, y0, y0 + fh, val(O.keys[2])); dimH(sx, sx + sw, y0 - 9, val(O.keys[1])); if (!O.cyl) dimV(x0 - 9, ty, ty + th, val(O.keys[1]));
  // isometrisk visning: giver et indtryk af formen, men er ikke i skala
  { const c30 = Math.cos(Math.PI / 6), ki = Math.min(104 / ((W + D) * c30), 84 / ((W + D) / 2 + H)), ox = sx + D * c30 * ki + 4, oy = ty + H * ki + 6, P = ([x, y, z]) => [ox + (x - y) * c30 * ki, oy + (x + y) * 0.5 * ki - z * ki];
    const box = (lo, hi, lag) => { const q = (i) => P([i & 1 ? hi[0] : lo[0], i & 2 ? hi[1] : lo[1], i & 4 ? hi[2] : lo[2]]); for (const [a, b, hid] of [[4, 5], [5, 7], [7, 6], [6, 4], [1, 5], [3, 7], [2, 6], [1, 3], [3, 2], [0, 1, 1], [0, 2, 1], [0, 4, 1]]) A.linje([q(a), q(b)], hid ? "skjult" : lag); };
    box([0, 0, 0], O.size, "synlig"); parts.forEach((p) => box(p.lo, p.hi, "skjult")); A.tekst("Isometrisk (ikke i skala)", ox, oy + (W + D) * 0.5 * ki + 7, 2.6, { anker: "middle" }); }
  // højre spalte: mål med kilde, dele og forbehold
  let y = 20; const X = 300, row = (t, st = 2.7, o = {}) => { A.tekst(String(t).slice(0, 62), X, y, st, o); y += st * 1.75; };
  row("Mål og kilder", 3.6, { fed: true }); y += 1;
  for (const [key, d] of Object.entries(geo.dims)) { row(`${DIM[key] || key}: ${mm(d.mm)} mm  (${d.status === "user" ? "målt af dig" : (KNOW[d.status]?.[0] || d.status).toLowerCase()})`, 2.9); const e = d.evidence?.[0]; if (e) { row(e.title || e.site || "", 2.3); if (e.quote) row(`"${e.quote}"`, 2.3); } y += 1; }
  for (const d of geo.other || []) row(`${d.name}: ${mm(d.mm)} mm`, 2.7);
  if (meta.specs?.length) { y += 3; row("Data", 3.2, { fed: true }); meta.specs.slice(0, 10).forEach(([n, v, s]) => row(`${n}: ${v}${s ? `  (${s.toLowerCase()})` : ""}`)); }
  if (parts.length) { y += 3; row("Dele (plads og størrelse er skønnet)", 3.2, { fed: true }); parts.slice(0, 12).forEach((p, i) => row(`${i + 1}  ${p.name}`)); }
  y = Math.max(y + 4, 196); for (const t of ["Ydre mål er fra dokumentationen" + (user ? " eller målt af dig (*)." : "."), "Stiplede dele viser kun, hvor de omtrent sidder.", "Tegningen kan ikke bruges til fremstilling", "eller til at bestille reservedele efter."]) row(t, 2.4);
  A.boks(X - 4, 245, A.w - 10 - (X - 4), 42, "ramme"); y = 252; row(meta.name || "Ting", 4, { fed: true }); row(meta.model || "", 3); row(`Måltegning · skala ${scaleName(k)} · mål i mm`, 2.8); row(`Tegnet af Jarvis ud fra dokumentationen · ${meta.date || ""}`, 2.6); row("Status: principtegning", 2.6);
  return { ark: A, scale: k };
}

/** Samme tegning som lysende streger på mørk bund til skærmen. Filerne (PDF, DXF) er stadig sort på hvidt. */
export const holo = (svg) => svg.replace(/<rect x="0" y="0"[^>]*fill="#ffffff"\/>/, "").replace(/fill="#ffffff"/g, 'fill="none"').replace(/#111111/g, "currentColor");

/** Kortet på tingens side. */
export function cardHTML(geo, esc, meta = {}) {
  const S = sheet(geo, meta), miss = missing(geo), have = Object.entries(geo?.dims || {});
  const form = `<form class="tk-in" data-dims><div class="tk-two">${(S ? Object.keys(geo.dims).filter((k) => geo.dims[k].status === "user") : miss).map((k) => `<label>${DIM[k]} i mm<input name="${k}" inputmode="decimal" autocomplete="off" value="${S ? geo.dims[k].mm : ""}"></label>`).join("")}</div><button class="btn sub" type="submit">${S ? "Gem mål" : "Tegn den"}</button></form>`;
  if (S) return `<div class="card tk-bp"><h3>Måltegning og 3D-model</h3><div class="tk-sheet">${holo(S.ark.svg())}</div><div class="row tk-act"><button class="btn sm" type="button" data-view3d="0" data-built="1">Vis i 3D</button><button class="btn sub sm" type="button" data-bp="pdf">PDF</button><button class="btn sub sm" type="button" data-bp="dxf">DXF</button><button class="btn sub sm" type="button" data-bp="stl">STL</button></div>
    <p class="muted tk-lim">Ydre mål er fra dokumentationen${have.some(([, d]) => d.status === "user") ? " eller målt af dig" : ""}. Delenes plads og størrelse er et skøn og er tegnet stiplet.</p>${have.some(([, d]) => d.status === "user") ? `<details><summary>Ret mine egne mål</summary>${form}</details>` : ""}</div>`;
  return `<div class="card tk-bp"><h3>Måltegning og 3D-model</h3><p>${geo ? "Jeg fandt ikke alle ydre mål i dokumentationen." : "Jeg har ikke ledt efter mål til den her endnu. Tryk på Undersøg igen under Overblik, eller mål selv."} Mål den selv, så tegner jeg den.</p>${have.length ? `<p class="muted">Fundet: ${have.map(([k, d]) => `${DIM[k]} ${mm(d.mm)} mm`).map(esc).join(", ")}</p>` : ""}${form}</div>`;
}
