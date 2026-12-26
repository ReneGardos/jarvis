// Omgivelser i 3D: hvad står der om huset, og hvordan ser det ud? Gemmes i tegningen som
// m.omg = { v: have|luft|frit, grund: true = kun grunden, stil: virkelig|model|streg, under, traer, naboer, ting: [{ id, t, x, y, r, s, w?, d? }] } (mm, grader, y op = nord).
// Rene funktioner (ingen DOM) – testes i node.
import { houseBox } from "./site-elements.js";

export const STEDER = { have: "Have", luft: "Luftfoto", frit: "Frit" };
export const STILE = { virkelig: "Virkelig", model: "Arkitektmodel", streg: "Streg" };
export const UNDER = { graes: "Græs", mark: "Mark", sand: "Sand", fliser: "Fliser", sne: "Sne" };
/** Ting, man kan sætte ind. r = fri plads omkring midten (mm). flad = ligger på jorden og må overlappe. */
export const TING = {
  trae: { navn: "Løvtræ", r: 1500 }, naal: { navn: "Nåletræ", r: 1300 }, busk: { navn: "Busk", r: 700 }, haek: { navn: "Hæk", w: 6000, d: 700, r: 600 },
  hegn: { navn: "Hegn", w: 6000, d: 100, r: 400 }, sti: { navn: "Sti", w: 1300, d: 6000, flad: true, r: 0 }, vej: { navn: "Vej", w: 40000, d: 6000, flad: true, r: 0 }, soe: { navn: "Sø", w: 12000, d: 8000, flad: true, r: 0 }, hav: { navn: "Hav", w: 400000, d: 180000, flad: true, r: 0 },
  nabo: { navn: "Nabohus", w: 12500, d: 8200, r: 6000 }, blok: { navn: "Etagehus", w: 16000, d: 11000, r: 8000 }, bil: { navn: "Bil", w: 4400, d: 1800, r: 1800 }, person: { navn: "Person", r: 400 }, baenk: { navn: "Bænk", w: 1700, d: 600, r: 700 }, lampe: { navn: "Lygte", r: 400 }, sten: { navn: "Sten", r: 600 },
};
export const SKABELONER = { have: "Have", skov: "Skov", mark: "Mark", villavej: "Villavej", by: "By", kyst: "Kyst" };
export const MAX_TING = 160;
const STD = { v: "have", grund: false, stil: "virkelig", under: "graes", traer: true, naboer: true };
const uid = () => Math.random().toString(36).slice(2, 8);

/** Valgene med standard, hvor intet er valgt. Ukendte værdier falder tilbage. */
export function omgOf(m) {
  const o = m?.omg || {};
  return { v: STEDER[o.v] ? o.v : STD.v, grund: !!o.grund, stil: STILE[o.stil] ? o.stil : STD.stil, under: UNDER[o.under] ? o.under : STD.under, traer: o.traer !== false, naboer: o.naboer !== false, ting: (Array.isArray(o.ting) ? o.ting : []).filter((t) => TING[t?.t] && Number.isFinite(t.x) && Number.isFinite(t.y)).slice(0, MAX_TING) };
}
export const saetOmg = (m, patch) => ({ ...m, omg: { ...omgOf(m), ...patch } });
/** Nøglen til "skal 3D bygges om?": ting i omgivelserne flyttes uden at bygge huset igen. */
export const udenTing = (m) => (m.omg?.ting ? { ...m, omg: { ...m.omg, ting: 0 } } : m);

/** Grundens omrids. Kendes skellet ikke, bruges en grund på 9 m til hver side af huset. */
export function grundOf(m, luft = 9000) {
  const g = m?.site?.grundPts; if (g?.length > 2) return g.map((p) => [p[0], p[1]]);
  const b = houseBox(m); return [[b.x0 - luft, b.y0 - luft], [b.x1 + luft, b.y0 - luft], [b.x1 + luft, b.y1 + luft], [b.x0 - luft, b.y1 + luft]];
}
export function iFlade([x, y], P) { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const [xi, yi] = P[i], [xj, yj] = P[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; }
/** Rammer punktet huset (eller et udhus) med r mm luft? */
export function iHus(m, [x, y], r = 0) {
  const b = houseBox(m); if (x > b.x0 - r && x < b.x1 + r && y > b.y0 - r && y < b.y1 + r) return true;
  return (m.site?.udhuse || []).some((u) => { const X = (u.pts || []).map((p) => p[0]), Y = (u.pts || []).map((p) => p[1]); return X.length > 2 && x > Math.min(...X) - r && x < Math.max(...X) + r && y > Math.min(...Y) - r && y < Math.max(...Y) + r; });
}

/** Sæt en ting ind. Returnerer { m, id, tekst } eller { fejl }. */
export function indsaetTing(m, t, [x, y], opt = {}) {
  const T = TING[t], o = omgOf(m); if (!T) return { fejl: "Ukendt ting." };
  if (o.ting.length >= MAX_TING) return { fejl: `Der kan højst stå ${MAX_TING} ting. Slet nogle først.` };
  if (o.grund && !T.flad && !iFlade([x, y], grundOf(m))) return { fejl: "Det er uden for grunden. Slå Kun grunden fra, eller tryk inden for skel." };
  if (!T.flad && iHus(m, [x, y], Math.min(T.r, 700))) return { fejl: "Der står huset. Tryk ude på jorden." };
  const id = uid(); return { m: saetOmg(m, { ting: [...o.ting, { id, t, x: Math.round(x), y: Math.round(y), r: 0, s: 1, ...opt }] }), id, tekst: `${T.navn} sat ind.` };
}
export function retTing(m, id, patch) {
  const o = omgOf(m), t = o.ting.find((x) => x.id === id); if (!t) return { fejl: "Tingen findes ikke mere." };
  const n = { ...t, ...patch }; n.s = Math.max(0.4, Math.min(3, n.s || 1)); n.r = (((n.r || 0) % 360) + 360) % 360; n.x = Math.round(n.x); n.y = Math.round(n.y);
  if (!TING[t.t].flad && iHus(m, [n.x, n.y], 300)) return { fejl: "Der står huset." };
  if (o.grund && !TING[t.t].flad && !iFlade([n.x, n.y], grundOf(m))) return { fejl: "Det er uden for grunden." };
  return { m: saetOmg(m, { ting: o.ting.map((x) => (x.id === id ? n : x)) }) };
}
export const sletTing = (m, id) => ({ m: saetOmg(m, { ting: omgOf(m).ting.filter((x) => x.id !== id) }) });

const slump = (s) => { let a = s >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
/** En færdig omgivelse som ting, man bagefter kan flytte og slette. Samme frø giver samme sted. Vejen ligger mod syd. */
export function skabelon(m, navn, froe = 7) {
  if (!SKABELONER[navn]) return { fejl: "Ukendt sted." };
  const R = slump(froe * 101 + navn.length * 17), P = grundOf(m), X = P.map((p) => p[0]), Y = P.map((p) => p[1]), x0 = Math.min(...X), x1 = Math.max(...X), y0 = Math.min(...Y), y1 = Math.max(...Y), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, L = [], kun = omgOf(m).grund;
  const fri = (x, y, r) => !iHus(m, [x, y], r + 900) && L.every((q) => TING[q.t].flad ? !(q.t !== "sti" && Math.abs(x - q.x) < q.w / 2 + r && Math.abs(y - q.y) < q.d / 2 + r) : Math.hypot(q.x - x, q.y - y) > (TING[q.t].r + r) * 0.85);
  const saet = (t, x, y, o = {}) => { const T = TING[t]; if (kun && !(T.flad && t !== "vej" && t !== "hav") && !iFlade([x, y], P)) return false; if (!T.flad && !o.tving && !fri(x, y, T.r)) return false; const { tving, ...q } = o; void tving; L.push({ id: uid(), t, x: Math.round(x), y: Math.round(y), r: 0, s: 1, ...(T.w ? { w: T.w, d: T.d } : {}), ...q }); return true; };
  const spred = (t, n, ax, bx, ay, by, o = () => ({})) => { for (let i = 0, k = 0; i < n && k < n * 12; k++) if (saet(t, ax + R() * (bx - ax), ay + R() * (by - ay), o())) i++; };
  const str = (a, b) => ({ s: Math.round((a + R() * (b - a)) * 100) / 100, r: Math.round(R() * 360) });
  const haek = (inde = 500) => { for (const [ax, ay, bx, by] of [[x0, y1 - inde, x1, y1 - inde], [x0 + inde, y0, x0 + inde, y1], [x1 - inde, y0, x1 - inde, y1]]) { const len = Math.hypot(bx - ax, by - ay); saet("haek", (ax + bx) / 2, (ay + by) / 2, { w: Math.round(len - 1400), r: Math.abs(by - ay) > 1 ? 90 : 0, tving: true }); } };
  const hb = houseBox(m), vejY = y0 - 5200, gang = () => { const len = hb.y0 - y0 + 300; if (len > 1500) saet("sti", (hb.x0 + hb.x1) / 2, y0 + len / 2 - 300, { d: Math.round(len) }); };
  let under = "graes";
  if (navn === "have") { haek(); gang(); spred("trae", 4, x0 + 2500, x1 - 2500, hb.y1 + 2000, y1 - 2500, () => str(0.55, 0.95)); spred("busk", 9, x0 + 1300, x1 - 1300, y0 + 1300, y1 - 1300, () => str(0.7, 1.3)); saet("baenk", hb.x1 + 3200, hb.y0 + 1500, { r: 270 }); spred("sten", 3, x0 + 2000, x1 - 2000, y0 + 2000, y1 - 2000, () => str(0.6, 1.2)); }
  if (navn === "skov") { gang(); const k = kun ? 0 : 26000; spred("naal", 26, x0 - k, x1 + k, y0 - k * 0.3, y1 + k, () => str(0.8, 1.5)); spred("trae", 24, x0 - k, x1 + k, y0 - k * 0.3, y1 + k, () => str(0.8, 1.35)); spred("busk", 16, x0 - k / 2, x1 + k / 2, y0, y1 + k / 2, () => str(0.6, 1.3)); spred("sten", 6, x0, x1, y0, y1, () => str(0.7, 1.8)); }
  if (navn === "mark") { under = "mark"; gang(); if (!kun) saet("vej", cx, vejY, { w: 160000, d: 4500 }); spred("trae", 5, x0 + 1500, x1 - 1500, y0 + 1500, y1 - 1500, () => str(0.8, 1.2)); if (!kun) { spred("trae", 9, x0 - 60000, x1 + 60000, y1 + 45000, y1 + 60000, () => str(1, 1.5)); for (let i = -3; i < 4; i++) saet("hegn", cx + i * 6000, y1 + 1200, { tving: true }); } }
  if (navn === "villavej") { haek(); gang(); if (!kun) { saet("vej", cx, vejY, { w: 140000 }); const br = Math.max(24000, x1 - x0); for (const i of [-2, -1, 1, 2]) { saet("nabo", cx + i * br, (hb.y0 + hb.y1) / 2 + (R() - 0.5) * 3000, { r: 0, s: 0.92 + R() * 0.16, tving: true }); saet("trae", cx + i * br + 9000 * (R() > 0.5 ? 1 : -1), y1 - 3000, str(0.6, 1)); } for (const i of [-2, -1, 0, 1, 2]) saet("nabo", cx + i * br + 4000, vejY - 17000, { r: 180, s: 0.92 + R() * 0.16, tving: true }); for (let i = -3; i < 4; i++) saet("lampe", cx + i * 18000 + 6000, vejY + 3900, { tving: true }); saet("bil", cx - 15000, vejY + 1700, { r: 0, tving: true }); saet("bil", cx + 24000, vejY - 1700, { r: 180, tving: true }); } spred("trae", 3, x0 + 2500, x1 - 2500, y0 + 2500, y1 - 2500, () => str(0.5, 0.85)); spred("busk", 7, x0 + 1300, x1 - 1300, y0 + 1300, y1 - 1300, () => str(0.7, 1.2)); saet("person", (hb.x0 + hb.x1) / 2 + 1500, y0 + 1500, { r: 30 }); }
  if (navn === "by") { under = "fliser"; if (!kun) { saet("vej", cx, vejY - 1500, { w: 170000, d: 8000 }); const g = 5000; for (const s of [-1, 1]) for (let i = 0; i < 3; i++) saet("blok", s > 0 ? x1 + g + 8000 + i * 16100 : x0 - g - 8000 - i * 16100, (hb.y0 + hb.y1) / 2 + 1500, { s: 1, h: 3 + Math.floor(R() * 3), tving: true }); for (let i = -3; i < 4; i++) saet("blok", cx + i * 16100, y1 + 15000, { h: 3 + Math.floor(R() * 3), tving: true }); for (let i = -4; i < 5; i++) saet("trae", cx + i * 11000 + 3000, y0 - 700, { s: 0.7, r: i * 40 }); saet("bil", cx - 14000, vejY + 500, { r: 0, tving: true }); saet("bil", cx + 12000, vejY - 3400, { r: 180, tving: true }); saet("bil", cx + 31000, vejY + 500, { r: 0, tving: true }); } spred("person", 6, x0, x1, y0 - (kun ? -500 : 1000), y0 + 4000, () => ({ r: Math.round(R() * 360) })); saet("baenk", cx + 6000, y0 + 1600, { r: 180 }); spred("busk", 4, x0 + 1500, x1 - 1500, y1 - 4000, y1 - 1500, () => str(0.8, 1.2)); }
  if (navn === "kyst") { under = "sand"; gang(); if (!kun) saet("hav", cx, y1 + 14000 + 90000, {}); const k = kun ? 0 : 14000; spred("busk", 22, x0 - k, x1 + k, y0 - k, y1 + k * 0.4, () => str(0.45, 0.95)); spred("sten", 14, x0 - k, x1 + k, y1 - 2000, y1 + k * 0.8, () => str(0.6, 1.9)); spred("naal", 5, x0 - k, x1 + k, y0 - k, y0 + 3000, () => str(0.6, 0.9)); saet("baenk", hb.x0 + 2000, hb.y1 + 3200, { r: 180 }); spred("person", 2, x0, x1, y1 - 2500, y1, () => ({ r: 0 })); }
  return { m: saetOmg(m, { v: "frit", under, ting: L.slice(0, MAX_TING) }), tekst: `${SKABELONER[navn]} er lagt om huset. Alt kan flyttes og slettes.` };
}

/** Punkt i luftfotoet → tegningen (mm). M = fotoMatrix(frame, bbox, størrelse). */
export const fotoTilTegning = (M, px, py) => [M[0] * px + M[2] * py + M[4], -(M[1] * px + M[3] * py + M[5])];
export function tegningTilFoto(M, x, y) { const X = x - M[4], Y = -y - M[5], d = M[0] * M[3] - M[1] * M[2]; return [(M[3] * X - M[2] * Y) / d, (M[0] * Y - M[1] * X) / d]; }

/**
 * Skønnede træer i et luftfoto: mørke, grønne og urolige pletter. d = { data (RGBA), w, h }, mpp = meter pr. pixel.
 * Returnerer [{ px, py, r (m) }]. Et skøn: på fotos taget før løvspring findes løvtræer ikke.
 */
export function traerIFoto(d, mpp, max = 60) {
  const c = Math.max(2, Math.round(1 / mpp)), nx = Math.floor(d.w / c), ny = Math.floor(d.h / c), G = new Float32Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    let r = 0, g = 0, b = 0, l2 = 0, n = 0; for (let y = j * c; y < (j + 1) * c; y += 2) for (let x = i * c; x < (i + 1) * c; x += 2) { const k = (y * d.w + x) * 4, R = d.data[k], Q = d.data[k + 1], B = d.data[k + 2], l = 0.3 * R + 0.59 * Q + 0.11 * B; r += R; g += Q; b += B; l2 += l * l; n++; }
    r /= n; g /= n; b /= n; const l = 0.3 * r + 0.59 * g + 0.11 * b, sp = Math.sqrt(Math.max(0, l2 / n - l * l));
    G[j * nx + i] = g > r * 1.05 && g > b * 1.05 && l < 100 && l > 14 && sp > 3 ? 1 : 0;
  }
  const taet = (i, j, q) => { let s = 0, n = 0; for (let y = -q; y <= q; y++) for (let x = -q; x <= q; x++) { if (x * x + y * y > q * q + 0.5) continue; n++; const X = i + x, Y = j + y; if (X >= 0 && Y >= 0 && X < nx && Y < ny) s += G[Y * nx + X]; } return s / n; };
  const K = []; for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) if (G[j * nx + i]) { let q = 0; while (q < 5 && taet(i, j, q + 1) > 0.78) q++; if (q >= 1) K.push([q + taet(i, j, q + 1), i, j, q]); }
  K.sort((a, b) => b[0] - a[0]); const ud = [];
  for (const [, i, j, q] of K) { if (ud.length >= max) break; const r = Math.max(1.6, q + 0.6), px = (i + 0.5) * c, py = (j + 0.5) * c; if (ud.every((u) => Math.hypot(u.px - px, u.py - py) * mpp > (u.r + r) * 0.8)) ud.push({ px, py, r }); }
  return ud;
}
