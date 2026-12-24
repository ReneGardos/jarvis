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
  out.push({ navn: "Døre og vinduer", ting: Object.entries(AABNINGER).map(([type, a]) => ({ type, navn: a.navn, w: a.o.width, d: 200, slags: "aabning" })) });
  return out;
}
export const erAabning = (type) => !!AABNINGER[type];
export const navnAf = (type) => AABNINGER[type]?.navn || CATALOG[type]?.navn || type;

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
  const c = CATALOG[type]; if (!c) return { fejl: "Ukendt element." };
  const s = snap ? snapMoebel(m, type, pt, rot) : { x: pt[0], y: pt[1], rot }, n2 = addItem(m, type, [s.x, s.y], { rot: s.rot });
  return { m: n2, id: n2.items[n2.items.length - 1].id, tekst: `${c.navn} sat ind${s.vedVaeg ? " op ad væggen" : ""}.` };
}
/** Flyt et møbel hen, hvor det slippes (stiller sig op ad en væg, hvis den er tæt på). { m, tekst } eller { fejl }. */
export function flyt(m, id, pt, { snap = true } = {}) {
  const t = (m.items || []).find((x) => x.id === id); if (!t) return { fejl: "Møblet findes ikke længere." };
  const s = snap ? snapMoebel(m, t.type, pt, t.rot || 0) : { x: pt[0], y: pt[1], rot: t.rot || 0 }; let n = moveItem(m, id, [s.x, s.y]);
  if (s.vedVaeg && s.rot !== (t.rot || 0)) { const i = n.items.findIndex((x) => x.id === id); n.items[i].rot = s.rot; }
  return { m: n, tekst: `${navnAf(t.type)} flyttet${s.vedVaeg ? " op ad væggen" : ""}.` };
}
export const drej = (m, id) => ((m.items || []).some((x) => x.id === id) ? { m: rotateItem(m, id, 90) } : { fejl: "Møblet findes ikke længere." });
export const slet = (m, id) => ((m.items || []).some((x) => x.id === id) ? { m: removeItem(m, id) } : { fejl: "Møblet findes ikke længere." });
/** Møblet under et punkt (øverste først) – id eller null. */
export function moebelVed(m, [x, y], pad = 80) {
  for (const t of [...(m.items || [])].reverse()) { const q = (((t.rot || 0) % 180) + 180) % 180 === 90, w = (q ? t.d : t.w) / 2 + pad, d = (q ? t.w : t.d) / 2 + pad; if (x >= t.x - w && x <= t.x + w && y >= t.y - d && y <= t.y + d) return t.id; }
  return null;
}
