// Træk og slip: sæt et element ind dér, hvor man slipper det – møbler, inventar, døre og vinduer.
// Møbler, der hører til ved en væg, stiller sig op ad den nærmeste væg med ryggen til. Døre og vinduer sætter sig i den nærmeste væg.
// Rene funktioner (ingen DOM) – bruges både af Plan (2D) og 3D. Koordinater i mm; nord = større y.
import { CATALOG, KATEGORIER, addItem, moveItem, rotateItem, removeItem } from "./cad-items.js";
import { validateModel } from "./cad.js";

const clone = (m) => JSON.parse(JSON.stringify(m));
/** Åbninger, der kan trækkes ind i en væg. kun: "ext" = kun ydervæg. */
export const AABNINGER = {
  doer: { navn: "Dør", o: { type: "door", width: 900, height: 2100, sill: 0 } },
  dobbeltdoer: { navn: "Dobbeltdør", o: { type: "door", width: 1600, height: 2100, sill: 0 } },
  terrassedoer: { navn: "Terrassedør", kun: "ext", o: { type: "door", width: 1800, height: 2100, sill: 0, style: "terrasse", glas: true } },
  vindue: { navn: "Vindue 120 × 120", kun: "ext", o: { type: "window", width: 1200, height: 1200, sill: 900 } },
  vindue_stort: { navn: "Stort vindue 180 × 140", kun: "ext", o: { type: "window", width: 1800, height: 1400, sill: 700 } },
  glasparti: { navn: "Glasparti til gulv", kun: "ext", o: { type: "window", width: 2400, height: 2100, sill: 50 } },
};
// Møbler, der står frit i rummet (alt andet stiller sig op ad en væg, hvis det slippes tæt på en)
const FRIT = /^(spisebord|rundbord|koekkenoe|sofabord|lænestol|taeppe|plante|gulvlampe|pendel|badekarfrit|trappe|loftslem)/;
const ROT = { n: 0, w: 90, s: 180, e: 270 };

/** Menuen: [{ navn, ting: [{ type, navn, w, d, slags: "moebel" | "aabning" }] }] – møbler efter kategori, derefter døre og vinduer. */
export function dropMenu() {
  const kats = [...new Set([...KATEGORIER, ...Object.values(CATALOG).map((c) => c.kat)])];
  const out = kats.map((k) => ({ navn: k, ting: Object.entries(CATALOG).filter(([, c]) => c.kat === k).map(([type, c]) => ({ type, navn: c.navn, w: c.w, d: c.d, slags: "moebel" })) })).filter((g) => g.ting.length);
  out.push({ navn: "Vægge", ting: [{ type: "skillevaeg", navn: "Skillevæg (deler rummet)", w: 3000, d: 110, slags: "vaeg" }, { type: "kortvaeg", navn: "Kort væg (1,5 m ud fra væggen)", w: 1500, d: 110, slags: "vaeg" }] });
  out.push({ navn: "Døre og vinduer", ting: Object.entries(AABNINGER).map(([type, a]) => ({ type, navn: a.navn, w: a.o.width, d: 200, slags: "aabning" })) });
  return out;
}
export const erAabning = (type) => !!AABNINGER[type];
export const navnAf = (type) => (type === "skillevaeg" ? "Skillevæg" : type === "kortvaeg" ? "Kort væg" : null) || AABNINGER[type]?.navn || CATALOG[type]?.navn || type;

const lodret = (w) => Math.abs(w.x1 - w.x2) <= 5, vandret = (w) => Math.abs(w.y1 - w.y2) <= 5;
/** Nærmeste lige væg til et punkt: { w, i, v (lodret), k (væggens linje), t (plads langs væggen), dist, a, b } – eller null. */
export function naermesteVaeg(m, [x, y], { kun = null, max = Infinity } = {}) {
  let best = null;
  (m.walls || []).forEach((w, i) => { const v = lodret(w); if (!v && !vandret(w)) return; if (kun === "ext" && w.type === "int") return;
    const k = v ? w.x1 : w.y1, a = Math.min(v ? w.y1 : w.x1, v ? w.y2 : w.x2), b = Math.max(v ? w.y1 : w.x1, v ? w.y2 : w.x2), t = v ? y : x, along = t < a ? a - t : t > b ? t - b : 0, dist = Math.hypot((v ? x : y) - k, along);
    if (dist <= max && (!best || dist < best.dist)) best = { w, i, v, k, t: Math.max(a, Math.min(b, t)), dist, a, b }; });
  return best;
}
/**
 * Hvor ender et møbel, der slippes i [x, y]? Hører det til ved en væg og slippes højst ca. 60 cm fra den, stiller det sig op ad væggen med ryggen til.
 * { x, y, rot, vedVaeg }
 */
export function snapMoebel(m, type, [x, y], rot = 0) {
  const c = CATALOG[type]; if (!c || FRIT.test(type)) return { x: Math.round(x / 50) * 50, y: Math.round(y / 50) * 50, rot, vedVaeg: false };
  const n = naermesteVaeg(m, [x, y], { max: c.d / 2 + 650 }); if (!n || n.t !== (n.v ? y : x)) return { x: Math.round(x / 50) * 50, y: Math.round(y / 50) * 50, rot, vedVaeg: false };
  const half = (n.w.thickness || (n.w.type === "int" ? 108 : 300)) / 2 + 20, side = n.v ? (x >= n.k ? "w" : "e") : y >= n.k ? "s" : "n";   // hvilken side af rummet væggen er
  const off = half + c.d / 2, lim = (t) => Math.max(n.a + c.w / 2 + 60, Math.min(n.b - c.w / 2 - 60, t));
  return n.v ? { x: Math.round(n.k + (side === "w" ? off : -off)), y: Math.round(lim(y) / 50) * 50, rot: ROT[side], vedVaeg: true } : { x: Math.round(lim(x) / 50) * 50, y: Math.round(n.k + (side === "s" ? off : -off)), rot: ROT[side], vedVaeg: true };
}
/**
 * Slip et element i tegningen. Returnerer { m, id (møblets id), tekst } eller { fejl }.
 * Møbler: lægges ind (og stiller sig op ad væggen). Døre og vinduer: sættes i den nærmeste væg (højst 1,2 m væk), hvor der er plads.
 */
export function slip(m, type, pt, { rot = 0, snap = true } = {}) {
  if (!m?.walls) return { fejl: "Der er ingen tegning at sætte noget ind i." };
  if (!pt || !Number.isFinite(pt[0]) || !Number.isFinite(pt[1])) return { fejl: "Slip det inde på tegningen." };
  if (AABNINGER[type]) { const A = AABNINGER[type], n = naermesteVaeg(m, pt, { kun: A.kun, max: 1200 });
    if (!n) return { fejl: A.kun === "ext" ? `${A.navn} skal sættes i en ydervæg – slip den tæt på en.` : `${A.navn} skal sættes i en væg – slip den tæt på en.` };
    const L = n.b - n.a, wd = A.o.width; if (L < wd + 240) return { fejl: `Væggen er for kort til ${A.navn.toLowerCase()} (${Math.round(L / 10)} cm).` };
    const dir = (n.v ? n.w.y2 - n.w.y1 : n.w.x2 - n.w.x1) >= 0 ? 1 : -1, start = n.v ? n.w.y1 : n.w.x1, andre = (n.w.openings || []).map((o) => [o.pos - o.width / 2 - 150, o.pos + o.width / 2 + 150]);
    // nærmeste ledige plads langs væggen
    const want = Math.max(wd / 2 + 120, Math.min(L - wd / 2 - 120, (n.t - start) * dir)), fri = (p) => p - wd / 2 >= 120 && p + wd / 2 <= L - 120 && andre.every(([a, b]) => p + wd / 2 <= a || p - wd / 2 >= b);
    let pos = null; for (let d = 0; d <= L && pos == null; d += 50) for (const p of [want - d, want + d]) if (fri(p)) { pos = p; break; }
    if (pos == null) return { fejl: `Der er ikke plads til ${A.navn.toLowerCase()} i den væg – der sidder allerede en dør eller et vindue.` };
    const n2 = clone(m); (n2.walls[n.i].openings ||= []).push({ ...A.o, pos: Math.round(pos) }); n2.walls[n.i].openings.sort((p, q) => p.pos - q.pos);
    try { const v = validateModel(n2); if (!v.ok) return { fejl: `${A.navn} kan ikke sidde dér.` }; } catch { return { fejl: `${A.navn} kan ikke sidde dér.` }; }
    return { m: n2, id: null, vaeg: n.i, tekst: `${A.navn} sat i ${n.w.type === "int" ? "indervæggen" : "ydervæggen"}.` }; }
  if (type === "skillevaeg") return skillevaeg(m, pt);
  if (type === "kortvaeg") return kortVaeg(m, pt);
  const c = CATALOG[type]; if (!c) return { fejl: "Ukendt element." };
  const s0 = snap ? snapMoebel(m, type, pt, rot) : { x: pt[0], y: pt[1], rot }, s = snap ? fri(m, type, s0) : s0, n2 = addItem(m, type, [s.x, s.y], { rot: s.rot });
  return { m: n2, id: n2.items[n2.items.length - 1].id, tekst: `${c.navn} sat ind${s.vedVaeg ? " op ad væggen" : ""}${s.rykket ? " – rykket lidt, så det ikke står oven i noget" : s.ovenI ? " – det står oven i noget andet, træk det fri" : ""}.` };
}
/** Flyt et møbel hen, hvor det slippes (stiller sig op ad en væg, hvis den er tæt på). { m, tekst } eller { fejl }. */
export function flyt(m, id, pt, { snap = true } = {}) {
  const t = (m.items || []).find((x) => x.id === id); if (!t) return { fejl: "Møblet findes ikke længere." };
  const s0 = snap ? snapMoebel(m, t.type, pt, t.rot || 0) : { x: pt[0], y: pt[1], rot: t.rot || 0 }, s = snap ? fri(m, t.type, s0, id) : s0; let n = moveItem(m, id, [s.x, s.y]);
  if (s.vedVaeg && s.rot !== (t.rot || 0)) { const i = n.items.findIndex((x) => x.id === id); n.items[i].rot = s.rot; }
  return { m: n, tekst: `${navnAf(t.type)} flyttet${s.vedVaeg ? " op ad væggen" : ""}${s.rykket ? " – rykket lidt, så det ikke står oven i noget" : ""}.` };
}
export const drej = (m, id) => ((m.items || []).some((x) => x.id === id) ? { m: rotateItem(m, id, 90) } : { fejl: "Møblet findes ikke længere." });
export const slet = (m, id) => ((m.items || []).some((x) => x.id === id) ? { m: removeItem(m, id) } : { fejl: "Møblet findes ikke længere." });
/** Møblet under et punkt (øverste først) – id eller null. */
export function moebelVed(m, [x, y], pad = 80) {
  for (const t of [...(m.items || [])].reverse()) { const q = (((t.rot || 0) % 180) + 180) % 180 === 90, w = (q ? t.d : t.w) / 2 + pad, d = (q ? t.w : t.d) / 2 + pad; if (x >= t.x - w && x <= t.x + w && y >= t.y - d && y <= t.y + d) return t.id; }
  return null;
}

// ---------------- Ikke oven i hinanden ----------------
// Ting, der gerne må ligge under eller hænge over andre
const LAG = /^(taeppe|pendel|loftslem|gulvlampe)/;
const boks = (t, x = t.x, y = t.y, rot = t.rot || 0) => { const q = ((rot % 180) + 180) % 180 === 90, w = (q ? t.d : t.w) / 2, d = (q ? t.w : t.d) / 2; return [x - w, y - d, x + w, y + d]; };
/**
 * Står møblet oven i et andet, rykkes det til nærmeste frie plads (højst 2,4 m, aldrig gennem en væg, langs væggen hvis det står op ad en).
 * Returnerer stedet med rykket: true – eller ovenI: true, hvis der ikke er en fri plads i nærheden.
 */
export function fri(m, type, s, uden = null) {
  const c = CATALOG[type]; if (!c || LAG.test(type)) return s; const me = { w: c.w, d: c.d }, andre = (m.items || []).filter((t) => t.id !== uden && CATALOG[t.type] && !LAG.test(t.type)).map((t) => boks({ ...t, w: t.w || CATALOG[t.type].w, d: t.d || CATALOG[t.type].d }));
  const W = (m.walls || []).filter((w) => lodret(w) || vandret(w)), gennemVaeg = (a) => W.some((w) => (lodret(w) ? w.x1 > a[0] + 30 && w.x1 < a[2] - 30 && Math.min(w.y1, w.y2) < a[3] - 30 && Math.max(w.y1, w.y2) > a[1] + 30 : w.y1 > a[1] + 30 && w.y1 < a[3] - 30 && Math.min(w.x1, w.x2) < a[2] - 30 && Math.max(w.x1, w.x2) > a[0] + 30));
  const ramt = (x, y, flyttet = true) => { const a = boks(me, x, y, s.rot); return (flyttet && gennemVaeg(a)) || andre.some((b) => a[0] < b[2] - 40 && a[2] > b[0] + 40 && a[1] < b[3] - 40 && a[3] > b[1] + 40); };
  if (!ramt(s.x, s.y, false)) return s;
  const lod = s.vedVaeg ? (s.rot === 90 || s.rot === 270) : null;   // op ad en lodret væg: ryk kun langs den (y)
  for (let d = 100; d <= 2400; d += 100) for (const [dx, dy] of [[d, 0], [-d, 0], [0, d], [0, -d], [d, d], [-d, d], [d, -d], [-d, -d]]) { if (lod === true && dx) continue; if (lod === false && dy) continue; if (!ramt(s.x + dx, s.y + dy)) return { ...s, x: s.x + dx, y: s.y + dy, rykket: true }; }
  return { ...s, ovenI: true };
}

// ---------------- Skillevæg ----------------
/** En skillevæg dér, hvor man slipper: den går tværs over rummet på den korte led, fra væg til væg. { m, tekst } eller { fejl }. */
export function skillevaeg(m, [x, y]) {
  const W = (m.walls || []).filter((w) => lodret(w) || vandret(w)); let e = Infinity, w0 = -Infinity, n = Infinity, s0 = -Infinity;
  for (const w of W) { if (lodret(w)) { const a = Math.min(w.y1, w.y2), b = Math.max(w.y1, w.y2); if (y < a - 60 || y > b + 60) continue; if (w.x1 > x) e = Math.min(e, w.x1); else w0 = Math.max(w0, w.x1); }
    else { const a = Math.min(w.x1, w.x2), b = Math.max(w.x1, w.x2); if (x < a - 60 || x > b + 60) continue; if (w.y1 > y) n = Math.min(n, w.y1); else s0 = Math.max(s0, w.y1); } }
  if (![e, w0, n, s0].every(Number.isFinite)) return { fejl: "Slip skillevæggen inde i et rum." };
  const bx = e - w0, by = n - s0, lodretVaeg = by <= bx, k = Math.round((lodretVaeg ? x : y) / 50) * 50, lo = lodretVaeg ? w0 : s0, hi = lodretVaeg ? e : n;
  if (k - lo < 900 || hi - k < 900) return { fejl: "For tæt på en væg – der skal være mindst 90 cm på hver side af skillevæggen." };
  if (Math.min(bx, by) < 1200) return { fejl: "Rummet er for smalt til en skillevæg." };
  const t = (m.walls.find((w) => w.type === "int")?.thickness) || 108, n2 = clone(m);
  n2.walls.push(lodretVaeg ? { x1: k, y1: s0, x2: k, y2: n, thickness: t, type: "int", openings: [] } : { x1: w0, y1: k, x2: e, y2: k, thickness: t, type: "int", openings: [] });
  try { if (!validateModel(n2).ok) return { fejl: "Skillevæggen kan ikke stå dér." }; } catch { return { fejl: "Skillevæggen kan ikke stå dér." }; }
  const L = lodretVaeg ? by : bx; return { m: n2, id: null, vaeg: n2.walls.length - 1, tekst: `Skillevæg på ${(L / 1000).toFixed(1).replace(".", ",")} m sat op. Træk en dør ind i den, så rummet kan nås.` };
}

// ---------------- Døre og vinduer: find, flyt og slet ----------------
/** Åbningen nærmest et punkt (højst max mm væk): { i (væg), j (åbning), o, w, x, y } eller null. */
export function aabningVed(m, [x, y], max = 700) { let best = null;
  (m.walls || []).forEach((w, i) => { const L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1) || 1; (w.openings || []).forEach((o, j) => { const ox = w.x1 + ((w.x2 - w.x1) / L) * o.pos, oy = w.y1 + ((w.y2 - w.y1) / L) * o.pos, along = Math.abs((x - ox) * ((w.x2 - w.x1) / L) + (y - oy) * ((w.y2 - w.y1) / L)), tvaers = Math.abs((x - ox) * (-(w.y2 - w.y1) / L) + (y - oy) * ((w.x2 - w.x1) / L)), d = Math.hypot(Math.max(0, along - o.width / 2), tvaers); if (d <= max && (!best || d < best.d)) best = { i, j, o, w, x: ox, y: oy, d }; }); });
  return best; }
/** Flyt en dør eller et vindue langs sin væg til punktet nærmest [x, y] (nærmeste ledige plads). { m, tekst } eller { fejl }. */
/** Hvor på væggen ender åbningen, hvis den trækkes hen til [x, y]? Nærmeste ledige plads (mm fra væggens start) – eller null. */
export function pladsLangsVaeg(m, i, j, [x, y]) {
  const w = m.walls?.[i], o = w?.openings?.[j]; if (!o) return null;
  const L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1) || 1, want0 = (x - w.x1) * ((w.x2 - w.x1) / L) + (y - w.y1) * ((w.y2 - w.y1) / L), wd = o.width, want = Math.max(wd / 2 + 120, Math.min(L - wd / 2 - 120, want0));
  const andre = w.openings.filter((_, k) => k !== j).map((q) => [q.pos - q.width / 2 - 150, q.pos + q.width / 2 + 150]), ok = (p) => p - wd / 2 >= 120 && p + wd / 2 <= L - 120 && andre.every(([a, b]) => p + wd / 2 <= a || p - wd / 2 >= b);
  for (let d = 0; d <= L; d += 50) for (const p of [want - d, want + d]) if (ok(p)) return Math.round(p);
  return null;
}
/** Flyt en dør eller et vindue langs sin væg til punktet nærmest [x, y] (nærmeste ledige plads). { m, tekst } eller { fejl }. */
export function flytAabning(m, i, j, pt) {
  const w = m.walls?.[i], o = w?.openings?.[j]; if (!o) return { fejl: "Døren eller vinduet findes ikke længere." };
  const pos = pladsLangsVaeg(m, i, j, pt); if (pos == null) return { fejl: "Der er ikke plads dér." };
  const n2 = clone(m); n2.walls[i].openings[j].pos = pos; n2.walls[i].openings.sort((p, q) => p.pos - q.pos);
  return { m: n2, tekst: `${o.type === "door" ? "Døren" : "Vinduet"} er flyttet ${Math.round(Math.abs(pos - o.pos) / 10)} cm.` };
}
export function sletAabning(m, i, j) { const o = m.walls?.[i]?.openings?.[j]; if (!o) return { fejl: "Døren eller vinduet findes ikke længere." }; const n2 = clone(m); n2.walls[i].openings.splice(j, 1); return { m: n2, tekst: `${o.type === "door" ? "Døren" : "Vinduet"} er fjernet.` }; }

/**
 * 3D: hvilken dør eller hvilket vindue peger en sigtelinje på? o og d er linjens start og retning i tegningens mål [x, y, højde].
 * { i, j, o (åbningen), t } – den nærmeste, hvis ingen væg står foran den – eller null.
 */
export function aabningISigte(m, o, d, { tag = false } = {}) { let best = null, mur = Infinity; const H = m.wallHeight || 2600, top = H + (tag ? 4000 : 0);   // med tag på kan man ikke se ned over væggene
  (m.walls || []).forEach((w, i) => { const L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1) || 1, ux = (w.x2 - w.x1) / L, uy = (w.y2 - w.y1) / L, nx = -uy, ny = ux, dn = d[0] * nx + d[1] * ny; if (Math.abs(dn) < 1e-6) return;
    const t = ((w.x1 - o[0]) * nx + (w.y1 - o[1]) * ny) / dn; if (t <= 0) return; const px = o[0] + d[0] * t, py = o[1] + d[1] * t, pz = o[2] + d[2] * t, along = (px - w.x1) * ux + (py - w.y1) * uy; if (along < 0 || along > L || pz < 0 || pz > top) return;
    const j = (w.openings || []).findIndex((q) => Math.abs(along - q.pos) <= q.width / 2 + 80 && pz >= (q.sill || 0) - 80 && pz <= (q.sill || 0) + (q.height || 2100) + 80);
    if (j >= 0) { if (!best || t < best.t) best = { i, j, o: w.openings[j], t }; } else mur = Math.min(mur, t); });   // en væg uden åbning dér spærrer for det, der ligger bagved
  return best && best.t <= mur ? best : null; }
/** Hvor på væg i rammer sigtelinjen? [x, y] eller null. */
export function punktPaaVaeg(m, i, o, d) { const w = m.walls?.[i]; if (!w) return null; const L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1) || 1, nx = -(w.y2 - w.y1) / L, ny = (w.x2 - w.x1) / L, dn = d[0] * nx + d[1] * ny; if (Math.abs(dn) < 1e-6) return null; const t = ((w.x1 - o[0]) * nx + (w.y1 - o[1]) * ny) / dn; return t > 0 ? [o[0] + d[0] * t, o[1] + d[1] * t] : null; }

// ---------------- Kort væg ----------------
/** En kort væg (1,5 m) vinkelret ud fra den nærmeste væg, ind i det rum, hvor den slippes – fx til en niche, en garderobe eller en køkkenhalvø. */
export function kortVaeg(m, [x, y], laengde = 1500) {
  const n = naermesteVaeg(m, [x, y], { max: 2500 }); if (!n || n.t !== (n.v ? y : x)) return { fejl: "Slip den korte væg højst 2,5 m fra den væg, den skal stå ud fra." };
  const sg = (n.v ? x : y) >= n.k ? 1 : -1, t = Math.round(n.t / 50) * 50; if (t - n.a < 600 || n.b - t < 600) return { fejl: "For tæt på et hjørne – der skal være mindst 60 cm til hver side." };
  // ikke midt i en dør eller et vindue i væggen
  const dir = (n.v ? n.w.y2 - n.w.y1 : n.w.x2 - n.w.x1) >= 0 ? 1 : -1, start = n.v ? n.w.y1 : n.w.x1, pos = (t - start) * dir; if ((n.w.openings || []).some((o) => Math.abs(o.pos - pos) < o.width / 2 + 200)) return { fejl: "Der sidder en dør eller et vindue dér – slip den ved siden af." };
  // stop før en anden væg
  let L = laengde; for (const w of m.walls) { if (w === n.w) continue; if (n.v ? vandret(w) : lodret(w)) continue;   // kun vægge parallelt med den, vi står ud fra, kan stå i vejen
    const k = n.v ? w.x1 : w.y1, a = Math.min(n.v ? w.y1 : w.x1, n.v ? w.y2 : w.x2), b = Math.max(n.v ? w.y1 : w.x1, n.v ? w.y2 : w.x2), d = (k - n.k) * sg; if (d > 0 && t >= a - 60 && t <= b + 60) L = Math.min(L, d < laengde + 900 ? (d <= laengde + 0 ? d : Math.min(laengde, d - 900)) : laengde); }
  if (L < 600) return { fejl: "Der er ikke plads til en kort væg dér." };
  const tyk = (m.walls.find((w) => w.type === "int")?.thickness) || 108, n2 = clone(m), e = n.k + sg * L;
  n2.walls.push(n.v ? { x1: n.k, y1: t, x2: e, y2: t, thickness: tyk, type: "int", openings: [] } : { x1: t, y1: n.k, x2: t, y2: e, thickness: tyk, type: "int", openings: [] });
  try { if (!validateModel(n2).ok) return { fejl: "Den korte væg kan ikke stå dér." }; } catch { return { fejl: "Den korte væg kan ikke stå dér." }; }
  return { m: n2, id: null, vaeg: n2.walls.length - 1, tekst: `Kort væg på ${(L / 1000).toFixed(1).replace(".", ",")} m sat op.` };
}
