// Træk og slip: sæt et element ind dér, hvor man slipper det – møbler, inventar, døre og vinduer.
// Møbler, der hører til ved en væg, stiller sig op ad den nærmeste væg med ryggen til. Døre og vinduer sætter sig i den nærmeste væg.
// Rene funktioner (ingen DOM) – bruges både af Plan (2D) og 3D. Koordinater i mm; nord = større y.
import { CATALOG, KATEGORIER, addItem, moveItem, rotateItem, removeItem } from "./cad-items.js";
import { validateModel } from "./cad.js";
import { FAM, nyFam } from "./familier.js";
import { GRUPPE, GRUPPER } from "./moebler-mere.js";
import { detectRooms } from "./cad-plan.js";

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
/** Møbler med frie mål i menuen: typen er "fam:<familie>:<nr. i str>", fx "fam:pejs:0". De lægges ind som type "egen" med fam. */
const FAMFRI = new Set(["ovalbord", "bord", "loungebord", "puf", "loftlampe", "udeliv", "haveting", "koekkenoe", "rumdeler", "skaerm"]), famCache = new Map();
export function opslagT(type) { if (CATALOG[type]) return CATALOG[type]; if (!String(type).startsWith("fam:")) return undefined; if (famCache.has(type)) return famCache.get(type); const [, k, i] = type.split(":"), F = FAM[k], v = F?.str[+i]; if (!v) return undefined;
  const navn = F.gruppe ? v[0] : `${F.navn.split(",")[0]}, ${v[0][0].toLowerCase()}${v[0].slice(1)}`, t = nyFam(k, { ...v[1], navn: navn.slice(0, 40) }), o = { ...CATALOG.egen, navn, w: t.w, d: t.d, h: t.h, ting: t, frit: FAMFRI.has(k) || (k === "smykke" && +i === 1) || (k === "spil" && +i < 4) }; famCache.set(type, o); return o; }
/** Hænger på væggen eller i loftet: må gerne være over andre ting. */
const haenger = (fam) => !!fam && FAM[fam]?.gulv?.({ w: 1, d: 1, h: 1 }, { type: 0 })?.length === 0;
const erLag = (type, t) => LAG.test(type) || haenger(t?.fam || opslagT(type)?.ting?.fam);
const MAGNET = 400;   // så tæt på væggen (mm fra møblets kant) griber den fat
const ROT = { n: 0, w: 90, s: 180, e: 270 };

/** Menuen: [{ navn, ting: [{ type, navn, w, d, slags: "moebel" | "aabning" }] }] – møbler efter kategori, derefter døre og vinduer. */
export function dropMenu() {
  const kats = [...new Set([...KATEGORIER, ...Object.values(CATALOG).map((c) => c.kat)])];
  const out = kats.map((k) => ({ navn: k, ting: Object.entries(CATALOG).filter(([, c]) => c.kat === k).map(([type, c]) => ({ type, navn: c.navn, w: c.w, d: c.d, slags: "moebel" })) })).filter((g) => g.ting.length);
  // Alle familier i deres færdige størrelser, i de grupper man leder i. Findes gruppen allerede, lægges de bagest i den
  for (const [g, navn] of Object.entries(GRUPPER)) { const ting = Object.entries(FAM).filter(([k, F]) => (F.gruppe || GRUPPE[k] || "skab") === g).sort((a, b) => !!b[1].gruppe - !!a[1].gruppe).flatMap(([k, F]) => F.str.map((_, i) => { const type = `fam:${k}:${i}`, o = opslagT(type); return { type, navn: o.navn, w: o.w, d: o.d, slags: "moebel", ting: o.ting }; })), har = out.find((x) => x.navn === navn); if (har) har.ting.push(...ting); else out.push({ navn, ting }); }
  out.push({ navn: "Vægge", ting: [{ type: "skillevaeg", navn: "Skillevæg (deler rummet)", w: 3000, d: 110, slags: "vaeg" }, { type: "kortvaeg", navn: "Kort væg (1,5 m ud fra væggen)", w: 1500, d: 110, slags: "vaeg" }] });
  out.push({ navn: "Døre og vinduer", ting: Object.entries(AABNINGER).map(([type, a]) => ({ type, navn: a.navn, w: a.o.width, d: 200, slags: "aabning" })) });
  return out;
}
export const erAabning = (type) => !!AABNINGER[type];
export const navnAf = (type) => (type === "skillevaeg" ? "Skillevæg" : type === "kortvaeg" ? "Kort væg" : null) || AABNINGER[type]?.navn || opslagT(type)?.navn || type;

export const lodret = (w) => Math.abs(w.x1 - w.x2) <= 5, vandret = (w) => Math.abs(w.y1 - w.y2) <= 5;
/** Nærmeste lige væg til et punkt: { w, i, v (lodret), k (væggens linje), t (plads langs væggen), dist, a, b } – eller null. */
export function naermesteVaeg(m, [x, y], { kun = null, max = Infinity } = {}) {
  let best = null;
  (m.walls || []).forEach((w, i) => { const v = lodret(w); if (!v && !vandret(w)) return; if (kun === "ext" && w.type === "int") return;
    const k = v ? w.x1 : w.y1, a = Math.min(v ? w.y1 : w.x1, v ? w.y2 : w.x2), b = Math.max(v ? w.y1 : w.x1, v ? w.y2 : w.x2), t = v ? y : x, along = t < a ? a - t : t > b ? t - b : 0, dist = Math.hypot((v ? x : y) - k, along);
    if (dist <= max && (!best || dist < best.dist)) best = { w, i, v, k, t: Math.max(a, Math.min(b, t)), dist, a, b }; });
  return best;
}
/**
 * Hvor ender et møbel, der slippes i [x, y]? Hører det til ved en væg og er kanten højst 40 cm fra den, stiller det sig op ad væggen med ryggen til.
 * { x, y, rot, vedVaeg }
 */
export function snapMoebel(m, type, [x, y], rot = 0, maal = null) {
  const o0 = opslagT(type), c = o0 && { ...o0, ...(maal || {}) }; if (!c || c.frit || FRIT.test(type)) return { x: Math.round(x / 50) * 50, y: Math.round(y / 50) * 50, rot, vedVaeg: false };
  const n = naermesteVaeg(m, [x, y], { max: c.d / 2 + MAGNET }); if (!n || n.t !== (n.v ? y : x)) return { x: Math.round(x / 50) * 50, y: Math.round(y / 50) * 50, rot, vedVaeg: false };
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
    return { m: n2, id: null, vaeg: n.i, pos: Math.round(pos), tekst: `${A.navn} sat i ${n.w.type === "int" ? "indervæggen" : "ydervæggen"}.` }; }
  if (type === "skillevaeg") return skillevaeg(m, pt);
  if (type === "kortvaeg") return kortVaeg(m, pt);
  const c = opslagT(type); if (!c) return { fejl: "Ukendt element." };
  const s0 = snap ? plads(m, type, pt, rot) : { x: pt[0], y: pt[1], rot }, s = snap ? fri(m, type, s0) : s0, n2 = laegInd(m, type, s);
  return { m: n2, id: n2.items[n2.items.length - 1].id, tekst: `${c.navn} sat ind${s.vedVaeg ? " op ad væggen" : ""}${s.rykket ? " – rykket lidt, så det ikke står oven i noget" : s.ovenI ? " – det står oven i noget andet, træk det fri" : ""}.` };
}
/** Et møbel fra kataloget eller en familie i færdig størrelse. */
const laegInd = (m, type, s) => { const o = opslagT(type); return o.ting ? addItem(m, "egen", [s.x, s.y], { ...JSON.parse(JSON.stringify(o.ting)), type: "egen", rot: s.rot, x: s.x, y: s.y }) : addItem(m, type, [s.x, s.y], { rot: s.rot }); };
/** Flyt et møbel hen, hvor det slippes (stiller sig op ad en væg, hvis den er tæt på). { m, tekst } eller { fejl }. */
export function flyt(m, id, pt, { snap = true } = {}) {
  const t = (m.items || []).find((x) => x.id === id); if (!t) return { fejl: "Møblet findes ikke længere." };
  const s0 = snap ? plads(m, t.type, pt, t.rot || 0, { w: t.w, d: t.d }, id) : { x: pt[0], y: pt[1], rot: t.rot || 0 }, s = snap ? fri(m, t.type, s0, id, { w: t.w, d: t.d }) : s0; let n = moveItem(m, id, [s.x, s.y]);
  if (s.vedVaeg && s.rot !== (t.rot || 0)) { const i = n.items.findIndex((x) => x.id === id); n.items[i].rot = s.rot; }
  return { m: n, tekst: `${t.navn || navnAf(t.type)} flyttet${s.vedVaeg ? " op ad væggen" : ""}${s.rykket ? " – rykket lidt, så det ikke står oven i noget" : ""}.` };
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
export const LAG = /^(taeppe|pendel|loftslem|gulvlampe)/;
/** Omsluttende kasse [x0, y0, x1, y1] – også når møblet står skævt. */
export const boks = (t, x = t.x, y = t.y, rot = t.rot || 0) => { const a = (rot * Math.PI) / 180, c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a)), w = Math.round((t.w * c + t.d * s) * 50) / 100, d = Math.round((t.w * s + t.d * c) * 50) / 100; return [x - w, y - d, x + w, y + d]; };
/**
 * Står møblet oven i et andet, rykkes det til nærmeste frie plads (højst 2,4 m, aldrig gennem en væg, langs væggen hvis det står op ad en).
 * Returnerer stedet med rykket: true – eller ovenI: true, hvis der ikke er en fri plads i nærheden.
 */
export function fri(m, type, s, uden = null, maal = null) {
  const c = opslagT(type); if (!c || erLag(type, uden && (m.items || []).find((t) => t.id === uden))) return s; const me = { w: maal?.w || c.w, d: maal?.d || c.d }, andre = (m.items || []).filter((t) => t.id !== uden && CATALOG[t.type] && !erLag(t.type, t)).map((t) => boks({ ...t, w: t.w || CATALOG[t.type].w, d: t.d || CATALOG[t.type].d }));
  const W = (m.walls || []).filter((w) => lodret(w) || vandret(w)), gennemVaeg = (a) => W.some((w) => (lodret(w) ? w.x1 > a[0] + 30 && w.x1 < a[2] - 30 && Math.min(w.y1, w.y2) < a[3] - 30 && Math.max(w.y1, w.y2) > a[1] + 30 : w.y1 > a[1] + 30 && w.y1 < a[3] - 30 && Math.min(w.x1, w.x2) < a[2] - 30 && Math.max(w.x1, w.x2) > a[0] + 30));
  const ramt = (x, y, flyttet = true) => { const a = boks(me, x, y, s.rot); return (flyttet && gennemVaeg(a)) || andre.some((b) => a[0] < b[2] - 40 && a[2] > b[0] + 40 && a[1] < b[3] - 40 && a[3] > b[1] + 40); };
  if (!ramt(s.x, s.y, false)) return s;
  const lod = s.vedVaeg ? (s.rot === 90 || s.rot === 270) : null;   // op ad en lodret væg: ryk kun langs den (y)
  for (let d = 100; d <= 2400; d += 100) for (const [dx, dy] of [[d, 0], [-d, 0], [0, d], [0, -d], [d, d], [-d, d], [d, -d], [-d, -d]]) { if (lod === true && dx) continue; if (lod === false && dy) continue; if (!ramt(s.x + dx, s.y + dy)) return { ...s, x: s.x + dx, y: s.y + dy, rykket: true }; }
  return { ...s, ovenI: true };
}

// ---------------- Hjælpelinjer: midt i rummet, på linje med andre møbler, midt for et vindue ----------------
const HJAELP = 100;   // så tæt på (mm) griber en hjælpelinje fat
/** Står der en væg mellem to punkter? */
export function vaegImellem(m, p, q) { const krydser = (a, b, c, d) => { const o = (u, v, w) => Math.sign((v[0] - u[0]) * (w[1] - u[1]) - (v[1] - u[1]) * (w[0] - u[0])); return o(a, b, c) !== o(a, b, d) && o(c, d, a) !== o(c, d, b); }; return (m.walls || []).some((w) => krydser(p, q, [w.x1, w.y1], [w.x2, w.y2])); }
/** De fire hjørner af et møbel, som det står (også skævt). */
export const moebelHjoerner = (t) => { const a = ((t.rot || 0) * Math.PI) / 180; return firkant(t.x, t.y, Math.cos(a), Math.sin(a), t.w, t.d); };
/**
 * Hvor lander møblet? Væggen griber først (snapMoebel), derefter hjælpelinjerne på den eller de led, der er fri.
 * Som snapMoebel, plus linjer: [{ a, b }] (til at tegne) og note ("midt i rummet", "på linje med sofa" …).
 */
export function plads(m, type, pt, rot = 0, maal = null, uden = null) {
  const s = snapMoebel(m, type, pt, rot, maal), c = opslagT(type); if (!c) return s;
  const mm = { w: maal?.w || c.w, d: maal?.d || c.d }, laast = s.vedVaeg ? (s.rot % 180 === 90 ? 0 : 1) : -1, P = [s.x, s.y], raa = [laast === 0 ? s.x : pt[0], laast === 1 ? s.y : pt[1]], b0 = boks(mm, raa[0], raa[1], s.rot), lag = erLag(type, uden && (m.items || []).find((t) => t.id === uden)), valg = [null, null];
  const andre = (m.items || []).filter((t) => t.id !== uden && CATALOG[t.type] && (lag || !erLag(t.type, t)) && Math.hypot(t.x - raa[0], t.y - raa[1]) < 6000 && !vaegImellem(m, raa, [t.x, t.y])).map((t) => ({ navn: (t.navn || CATALOG[t.type].navn).toLowerCase(), b: boks({ ...t, w: t.w || CATALOG[t.type].w, d: t.d || CATALOG[t.type].d }) }));
  const A = Object.fromEntries(afstande(m, b0, uden).map((q) => [q.side, q]));
  for (const k of [0, 1]) { if (k === laast) continue; const h = (b0[k + 2] - b0[k]) / 2, bud = [], til = (v, note, prio, o = null) => { const d = Math.abs(v - raa[k]); if (d <= HJAELP) bud.push({ v, note, o, d: d + prio }); };
    const f = A[k ? "n" : "e"], g = A[k ? "s" : "w"]; if (f && g) til(raa[k] + (f.mm - g.mm) / 2, f.mod === "væg" && g.mod === "væg" ? "midt mellem væggene" : "lige langt til begge sider", 0);
    for (const o of andre) { const lo = o.b[k], hi = o.b[k + 2], n = `på linje med ${o.navn}`; til((lo + hi) / 2, `midt for ${o.navn}`, 5, o); til(lo + h, n, 15, o); til(hi - h, n, 15, o); }
    for (const w of m.walls || []) { if (k ? !lodret(w) : !vandret(w)) continue; const L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1) || 1; for (const q of w.openings || []) { const c2 = [w.x1 + ((w.x2 - w.x1) / L) * q.pos, w.y1 + ((w.y2 - w.y1) / L) * q.pos], e = 1 - k, sg = Math.sign(raa[e] - c2[e]), foran = [...c2]; foran[e] += sg * (tykkelse(w) / 2 + 30); if (Math.abs(raa[e] - c2[e]) > 6000 || vaegImellem(m, [...raa.map((v, i) => (i === k ? c2[k] : v))], foran)) continue; til(c2[k], `midt for ${q.type === "door" ? "døren" : "vinduet"}`, 8, { b: [c2[0], c2[1], c2[0], c2[1]] }); } }
    bud.sort((x, y) => x.d - y.d); if (bud[0]) { valg[k] = bud[0]; P[k] = Math.round(bud[0].v); } }
  if (!valg[0] && !valg[1]) return s;
  const b = boks(mm, P[0], P[1], s.rot), linjer = []; valg.forEach((v, k) => { if (!v) return; const e = 1 - k, lo = Math.min(b[e], v.o ? v.o.b[e] : b[e]) - 250, hi = Math.max(b[e + 2], v.o ? v.o.b[e + 2] : b[e + 2]) + 250;
    const paa = v.note.startsWith("på linje") ? (Math.abs(b[k] - v.o.b[k]) < 2 ? b[k] : b[k + 2]) : P[k]; linjer.push(k ? { a: [lo, paa], b: [hi, paa] } : { a: [paa, lo], b: [paa, hi] }); });
  return { ...s, x: P[0], y: P[1], linjer, note: valg[0] && valg[1] && valg[0].note === "midt mellem væggene" && valg[1].note === valg[0].note ? "midt i rummet" : valg.filter(Boolean).sort((x, y) => x.d - y.d)[0].note };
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

// ---------------- Levende forhåndsvisning: hvad sker der, hvis man slipper NU? ----------------
export const tykkelse = (w) => w.thickness || (w.type === "int" ? 108 : 300);
const RET4 = { n: [0, 1], s: [0, -1], e: [1, 0], w: [-1, 0] };
/**
 * Fri afstand fra en boks [x0, y0, x1, y1] til nærmeste væg eller møbel i hver retning (målt fra midten af siden).
 * [{ side, mm, a, b, mod: "væg" | møblets navn }] – kun fra mindst (5 cm) til 8 m.
 */
export function afstande(m, b, uden = null, mindst = 50) { const out = [], cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2;
  for (const [side, [dx, dy]] of Object.entries(RET4)) { const v = dx !== 0, kant = side === "n" ? b[3] : side === "s" ? b[1] : side === "e" ? b[2] : b[0], sg = dx + dy, t = v ? cy : cx; let best = 8000, mod = null;
    for (const w of m.walls || []) { if (v ? !lodret(w) : !vandret(w)) continue; const k = v ? w.x1 : w.y1, lo = Math.min(v ? w.y1 : w.x1, v ? w.y2 : w.x2), hi = Math.max(v ? w.y1 : w.x1, v ? w.y2 : w.x2); if (t < lo || t > hi) continue; const d = (k - kant) * sg - tykkelse(w) / 2; if (d >= -20 && d < best) { best = Math.max(0, d); mod = "væg"; } }
    for (const q of m.items || []) { const c = CATALOG[q.type]; if (!c || q.id === uden || LAG.test(q.type)) continue; const o = boks({ ...q, w: q.w || c.w, d: q.d || c.d }); if (v ? t < o[1] || t > o[3] : t < o[0] || t > o[2]) continue; const d = (v ? (sg > 0 ? o[0] - kant : kant - o[2]) : sg > 0 ? o[1] - kant : kant - o[3]); if (d >= -20 && d < best) { best = Math.max(0, d); mod = c.navn.toLowerCase(); } }
    if (mod && best >= mindst) out.push({ side, mm: Math.round(best), a: v ? [kant, cy] : [cx, kant], b: v ? [kant + sg * best, cy] : [cx, kant + sg * best], mod }); }
  return out; }
/** Hjørnerne af en firkant langs en linje: midte (x, y), længde l langs (ux, uy), dybde t. */
export const firkant = (x, y, ux, uy, l, t) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [x + ux * a * l / 2 - uy * b * t / 2, y + uy * a * l / 2 + ux * b * t / 2]);
/** Fri væg til hver side af en åbning (til hjørnet eller den næste dør/vindue). */
export function vaegMaal(w, pos, bredde, uden = -1) { const L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1) || 1, ux = (w.x2 - w.x1) / L, uy = (w.y2 - w.y1) / L, P = (p) => [w.x1 + ux * p, w.y1 + uy * p]; let lo = 0, hi = L;
  (w.openings || []).forEach((q, k) => { if (k === uden) return; if (q.pos < pos) lo = Math.max(lo, q.pos + q.width / 2); else hi = Math.min(hi, q.pos - q.width / 2); });
  return [[pos - bredde / 2, lo], [pos + bredde / 2, hi]].map(([a, b]) => ({ mm: Math.round(Math.abs(a - b)), a: P(a), b: P(b), mod: "væg" })).filter((x) => x.mm >= 50); }
/**
 * Hvad sker der, hvis elementet slippes i pt? Ændrer ikke tegningen. id: et møbel, der allerede står der (flyttes).
 * { slags: "moebel" | "aabning" | "vaeg", hjoerner (4 punkter), maal, status: "ok" | "optaget", m (tegningen, som den vises) … } eller { fejl }.
 */
export function forhaandsvis(m, type, pt, { id = null, rot = 0 } = {}) {
  if (AABNINGER[type]) { const r = slip(m, type, pt); if (r.fejl) return r; const w = m.walls[r.vaeg], L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1) || 1, ux = (w.x2 - w.x1) / L, uy = (w.y2 - w.y1) / L, o = { ...AABNINGER[type].o, pos: r.pos };
    return { slags: "aabning", w, o, m: r.m, hjoerner: firkant(w.x1 + ux * r.pos, w.y1 + uy * r.pos, ux, uy, o.width, tykkelse(w) + 60), maal: vaegMaal(w, r.pos, o.width), status: "ok" }; }
  if (type === "skillevaeg" || type === "kortvaeg") { const r = slip(m, type, pt); if (r.fejl) return r; const w = r.m.walls[r.vaeg], L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1) || 1, ux = (w.x2 - w.x1) / L, uy = (w.y2 - w.y1) / L, x = (w.x1 + w.x2) / 2, y = (w.y1 + w.y2) / 2, t = tykkelse(w);
    return { slags: "vaeg", w, m: r.m, hjoerner: firkant(x, y, ux, uy, L, t), maal: afstande(m, lodret(w) ? [x - t / 2, y - 50, x + t / 2, y + 50] : [x - 50, y - t / 2, x + 50, y + t / 2]).filter((q) => (lodret(w) ? "ew" : "ns").includes(q.side)), status: "ok" }; }
  const c = opslagT(type), t = id ? (m.items || []).find((q) => q.id === id) : null; if (!c || !pt) return { fejl: "Slip det inde på tegningen." };
  const mm = { w: t?.w || c.w, d: t?.d || c.d }, s = plads(m, type, pt, t ? t.rot || 0 : rot, mm, id), optaget = fri(m, type, s, id, mm) !== s, b = boks(mm, s.x, s.y, s.rot);
  const n = id ? moveItem(m, id, [s.x, s.y]) : laegInd(m, type, s); if (id) n.items.find((q) => q.id === id).rot = s.rot;
  return { slags: "moebel", ...s, ...mm, m: n, hjoerner: moebelHjoerner({ ...mm, x: s.x, y: s.y, rot: s.rot }), maal: afstande(m, b, id), status: optaget ? "optaget" : "ok" };
}
/** Forhåndsvisning af en dør eller et vindue, der trækkes langs sin væg. */
export function forhaandsvisAabning(m, i, j, pt) { const w = m.walls?.[i], o = w?.openings?.[j], pos = pladsLangsVaeg(m, i, j, pt); if (pos == null) return { fejl: "Der er ikke plads dér." };
  const L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1) || 1, ux = (w.x2 - w.x1) / L, uy = (w.y2 - w.y1) / L; return { slags: "aabning", w, o: { ...o, pos }, hjoerner: firkant(w.x1 + ux * pos, w.y1 + uy * pos, ux, uy, o.width, tykkelse(w) + 60), maal: vaegMaal(w, pos, o.width, j), status: "ok" }; }

// ---------------- Flyt og slet en indervæg ----------------
/** 3D: hvilken væg peger sigtelinjen på? Den væg, der ses først. Nummer eller null. */
export function vaegISigte(m, o, d, { tag = false } = {}) { if (tag) return null; let best = null; const H = (m.wallHeight || 2600) + 120;
  (m.walls || []).forEach((w, i) => { const L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1) || 1, ux = (w.x2 - w.x1) / L, uy = (w.y2 - w.y1) / L, dn = -d[0] * uy + d[1] * ux; if (Math.abs(dn) < 1e-6) return; const t = (-(w.x1 - o[0]) * uy + (w.y1 - o[1]) * ux) / dn; if (t <= 0) return;
    const al = (o[0] + d[0] * t - w.x1) * ux + (o[1] + d[1] * t - w.y1) * uy, z = o[2] + d[2] * t; if (al < 0 || al > L || z < 0 || z > H) return; if (!best || t < best.t) best = { i, t, w }; });
  return best ? best.i : null; }
/**
 * Flyt en væg sidelæns til punktet pt. Vægge, der støder op til den, forlænges eller kortes af; døre og vinduer i dem bliver, hvor de er.
 * Fortsætter væggen i en anden på samme linje, bliver den stående, og der lukkes med et lille stykke væg, hvis det er nødvendigt.
 * Møbler, der står op ad væggen, følger med; møbler, den rammer, skubbes foran. Rumnavne holdes på deres egen side.
 * { m, i (væggens nummer bagefter), d (mm flyttet), moebler (antal flyttet), rum: [{ navn, foer, efter }], tekst } eller { fejl }.
 */
export function flytVaeg(m, i, pt, { rum = true, trin = 50 } = {}) {
  const w = m.walls?.[i]; if (!w) return { fejl: "Væggen findes ikke længere." }; const v = lodret(w); if (!v && !vandret(w)) return { fejl: "En skrå væg flyttes med grebene i Plan." };
  const K = v ? "x" : "y", T = v ? "y" : "x", k = w[K + 1], lo = Math.min(w[T + 1], w[T + 2]), hi = Math.max(w[T + 1], w[T + 2]); let min = -Infinity, max = Infinity;
  for (const q of m.walls) { if (q === w || (v ? !lodret(q) : !vandret(q))) continue; const a = Math.min(q[T + 1], q[T + 2]), b = Math.max(q[T + 1], q[T + 2]); if (b <= lo + 60 || a >= hi - 60) continue; const kq = q[K + 1]; if (kq > k + 5) max = Math.min(max, kq - 900); else if (kq < k - 5) min = Math.max(min, kq + 900); }
  if (min > k) min = k; if (max < k) max = k; const til = Math.max(min, Math.min(max, Math.round((v ? pt[0] : pt[1]) / trin) * trin)), d = til - k; if (!d) return { m, i, d: 0, moebler: 0, rum: [], tekst: "" };
  const n = clone(m), nw = n.walls[i], vaek = new Set(), par = (q) => (v ? lodret(q) : vandret(q)); nw[K + 1] = nw[K + 2] = til;
  // Fortsætter væggen på samme linje i den ene eller den anden ende?
  const naboer = [lo, hi].map((t) => m.walls.find((q, z) => z !== i && par(q) && Math.abs(q[K + 1] - k) <= 60 && [q[T + 1], q[T + 2]].some((e) => Math.abs(e - t) <= 60)) || null), naboVed = (t) => (Math.abs(t - lo) <= 60 ? naboer[0] : Math.abs(t - hi) <= 60 ? naboer[1] : null);
  for (let q = 0; q < n.walls.length; q++) { const x = n.walls[q]; if (q === i || (v ? !vandret(x) : !lodret(x))) continue; const t = x[T + 1]; if (t < lo - 60 || t > hi + 60) continue;   // vægge på tværs, der ender på den flyttede væg
    for (const e of [1, 2]) { const kk = K + e; if (Math.abs(x[kk] - k) > 60) continue; const L0 = Math.hypot(x.x2 - x.x1, x.y2 - x.y1), frem = Math.sign(x[K + (3 - e)] - x[kk]); if (naboVed(t) && frem === Math.sign(d)) continue; x[kk] = til; const L1 = Math.hypot(x.x2 - x.x1, x.y2 - x.y1);
      if (L1 < 30 && !(x.openings || []).length) { vaek.add(q); continue; } if (frem && Math.sign(x[K + (3 - e)] - til) !== frem) return { fejl: "Så langt kan væggen ikke flyttes." };
      if (e === 1) for (const o of x.openings || []) o.pos += L1 - L0; if ((x.openings || []).some((o) => o.pos - o.width / 2 < 60 || o.pos + o.width / 2 > L1 - 60)) return { fejl: "Der sidder en dør eller et vindue i vejen." }; } }
  naboer.forEach((q, z) => { if (!q) return; const t = z ? hi : lo, a = Math.min(k, til), b = Math.max(k, til); if (n.walls.some((x, y) => !vaek.has(y) && (v ? vandret(x) : lodret(x)) && Math.abs(x[T + 1] - t) <= 60 && Math.min(x[K + 1], x[K + 2]) <= a + 60 && Math.max(x[K + 1], x[K + 2]) >= b - 60)) return;
    const ext = w.type !== "int" || q.type !== "int" ? (w.type !== "int" ? w : q) : w; n.walls.push({ [K + 1]: k, [T + 1]: t, [K + 2]: til, [T + 2]: t, thickness: tykkelse(ext), type: ext.type, openings: [] }); });
  // Møbler og rumnavne
  const half = tykkelse(w) / 2, ki = v ? 0 : 1, ti = 1 - ki; let moebler = 0;
  for (const t of n.items || []) { const c = CATALOG[t.type]; if (!c || LAG.test(t.type) || t.type === "trappe") continue; const b = boks({ ...t, w: t.w || c.w, d: t.d || c.d }); if (Math.min(b[ti + 2], hi) - Math.max(b[ti], lo) < 100) continue; const sg = t[K] >= k ? 1 : -1, luft = (kk) => (sg > 0 ? b[ki] - kk : kk - b[ki + 2]) - half, foer = luft(k);
    if (foer > -40 && foer <= 80) t[K] = Math.round(t[K] + d); else if (foer > 0 && luft(til) < 20) t[K] = Math.round(t[K] + sg * (20 - luft(til))); else continue; moebler++; }
  for (const l of n.labels || []) { if (l[T] < lo || l[T] > hi) continue; const sg = l[K] >= k ? 1 : -1; if (sg * (l[K] - k) < 4000 && sg * (l[K] - til) < half + 400) l[K] = til + sg * (half + 500); }
  if (vaek.size) n.walls = n.walls.filter((_, q) => !vaek.has(q)); const ny = i - [...vaek].filter((q) => q < i).length;
  try { if (!validateModel(n).ok) return { fejl: "Væggen kan ikke stå dér." }; } catch { return { fejl: "Væggen kan ikke stå dér." }; }
  const ud = { m: n, i: ny, d, moebler, rum: [], tekst: `Væggen er flyttet ${Math.round(Math.abs(d) / 10)} cm.${moebler ? ` ${moebler === 1 ? "Et møbel" : `${moebler} møbler`} fulgte med.` : ""}` }; if (!rum) return ud;
  const A = detectRooms(m, 100), B = detectRooms(n, 100); if (A.length !== B.length) return { fejl: "Så bliver rummene åbne mod hinanden – væggen skal stadig nå væggene i enderne." };
  const mid = (r) => [r.lx ?? r.x ?? (r.bbox.x0 + r.bbox.x1) / 2, r.ly ?? r.y ?? (r.bbox.y0 + r.bbox.y1) / 2], brugt = new Set();
  for (const a of A) { const p = mid(a); let j = -1, bd = Infinity; B.forEach((b, x) => { if (brugt.has(x) || b.name !== a.name) return; const q = mid(b), e = Math.hypot(p[0] - q[0], p[1] - q[1]); if (e < bd) { bd = e; j = x; } }); if (j < 0) continue; brugt.add(j); if (Math.abs(B[j].area - a.area) >= 0.1) ud.rum.push({ navn: a.name || "Rum", foer: a.area, efter: B[j].area }); }
  return ud; }
export function sletVaeg(m, i) { const w = m.walls?.[i]; if (!w) return { fejl: "Væggen findes ikke længere." }; if (w.type !== "int") return { fejl: "En ydervæg slettes i Plan." }; const n = clone(m); n.walls.splice(i, 1); return { m: n, tekst: "Væggen er fjernet. Husk: den kan være bærende – spørg en ingeniør, før den rives ned." }; }
/** Er forskellen på to tegninger kun møbler (ikke trapper)? Så behøver 3D ikke bygge huset om. */
export function noegleUdenMoebler(m, ekstra = "") { return JSON.stringify({ ...m, items: (m.items || []).filter((t) => t.type === "trappe") }) + ekstra; }
