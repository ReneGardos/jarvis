// Afstande på tegningen: mål mellem to vilkårlige ting (væg, dør, vindue, møbel, skel, udhus), find de nærmeste naboer til det valgte,
// og sæt afstanden til et præcist mål – så flyttes den ene. Rene funktioner. Mål i mm; nord = større y.
// Nøgler som i flere.js: "w3" væg · "o3:1" åbning · "i:abc" møbel – og her også "s2" kant 2 i skellet og "u0" udhus 0.
import { wallGeom } from "./cad.js";
import { CATALOG } from "./cad-items.js";
import { detectRooms } from "./cad-plan.js";
import { laast, synlige } from "./moebel-lag.js";
import { LAG, boks, flytVaeg, lodret, tykkelse, vandret } from "./cad-drop.js";

const clone = (x) => JSON.parse(JSON.stringify(x)), I = { x: 0, y: 1 };
const nr = (k) => k.slice(1).split(":").map(Number);
export const cmT = (mm) => (Math.abs(mm) >= 1000 ? `${(mm / 1000).toFixed(2).replace(".", ",")} m` : `${String(Math.round(mm) / 10).replace(".", ",")} cm`);
const kasse = (P) => [Math.min(...P.map((p) => p[0])), Math.min(...P.map((p) => p[1])), Math.max(...P.map((p) => p[0])), Math.max(...P.map((p) => p[1]))];
const firkant = (b) => [[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]]];

/** En ting på tegningen: { k, art, b (kasse), pts, led ("x"|"y": den eneste retning, en væg kan måles i), langs (åbninger), skraa, fast }. null, hvis den ikke findes. */
export function del(m, k) {
  const a = k?.[0]; if (!a) return null;
  if (a === "w" || a === "o") {
    const [i, j] = nr(k), w = m.walls?.[i]; let g; try { g = wallGeom(w); } catch { return null; } const t = tykkelse(w) / 2, v = lodret(w), h = vandret(w), P = (d, o) => [w.x1 + g.ux * d + g.nx * o, w.y1 + g.uy * d + g.ny * o];
    if (a === "w") { const pts = [P(0, t), P(g.len, t), P(g.len, -t), P(0, -t)]; return { k, art: "vaeg", w, g, t, pts, b: kasse(pts), led: v ? "x" : h ? "y" : null, skraa: !v && !h, fast: !!(m._level && w.type !== "int") || !!w.bue || !!w.naht, ydre: w.type !== "int" }; }
    const o = w.openings?.[j]; if (!o) return null; const pts = [P(o.pos - o.width / 2, t), P(o.pos + o.width / 2, t), P(o.pos + o.width / 2, -t), P(o.pos - o.width / 2, -t)];
    return { k, art: o.type === "door" ? "doer" : "vindue", w, o, g, t, i, j, pts, b: kasse(pts), langs: v ? "y" : h ? "x" : null, skraa: !v && !h, ydre: w.type !== "int" };
  }
  if (a === "i") { const t0 = (m.items || []).find((q) => "i:" + q.id === k), c = CATALOG[t0?.type]; if (!t0) return null; const t = { ...t0, w: t0.w || c?.w || 600, d: t0.d || c?.d || 600 }, b = boks(t); return { k, art: "moebel", t, b, pts: firkant(b), fast: laast(m, t0) }; }
  if (a === "s") { const G = m.site?.grundPts, i = nr(k)[0], p = G?.[i], q = G?.[(i + 1) % G.length]; if (!(G?.length > 2) || !p) return null; const v = Math.abs(p[0] - q[0]) < 5, h = Math.abs(p[1] - q[1]) < 5; return { k, art: "skel", pts: [p, q], b: kasse([p, q]), led: v ? "x" : h ? "y" : null, skraa: !v && !h, fast: true }; }
  if (a === "u") { const u = m.site?.udhuse?.[nr(k)[0]]; return u?.pts?.length > 2 ? { k, art: "udhus", navn: u.type || "Udhus", pts: u.pts, b: kasse(u.pts), fast: true } : null; }
  return null;
}

const RUM = new WeakMap();
/** Rummene – regnes kun om, når vægge eller navne er nye. */
export function rumI(m) { if (!m.walls) return []; const g = RUM.get(m.walls); if (g && g.l === m.labels) return g.r; let r = []; try { r = detectRooms(m, 100); } catch { r = []; } RUM.set(m.walls, { l: m.labels, r }); return r; }
export const rumVedPkt = (m, x, y) => rumI(m).find((r) => (r.rects?.length ? r.rects : [r.bbox]).some((z) => x >= z.x0 - 60 && x <= z.x1 + 60 && y >= z.y0 - 60 && y <= z.y1 + 60)) || null;
/** Rummene på hver side af en væg eller åbning. */
export function siderAf(m, D) { const g = D.g, c = D.o ? D.o.pos : g.len / 2; return [1, -1].map((s) => { const o = s * (D.t + 200); return rumVedPkt(m, D.w.x1 + g.ux * c + g.nx * o, D.w.y1 + g.uy * c + g.ny * o); }); }
/** Et navn, man kan kende tingen på: "Dør Stue/Gang", "Vindue i Bad", "Væg Bad/Entré", "Sofa". */
export function navnAf(m, k) {
  const D = del(m, k); if (!D) return "det slettede"; if (D.art === "moebel") return D.t.navn || CATALOG[D.t.type]?.navn || "Møbel"; if (D.art === "skel") return "Skellet"; if (D.art === "udhus") return D.navn;
  if (D.art === "vaeg" && D.ydre && !D.skraa) { const S = siderAf(m, D), s = S[0] && !S[1] ? -1 : 1, x = D.g.nx * s, y = D.g.ny * s; return `Ydervæg mod ${Math.abs(x) > Math.abs(y) ? (x > 0 ? "øst" : "vest") : y > 0 ? "nord" : "syd"}`; }
  const R = [...new Set(siderAf(m, D).filter(Boolean).map((r) => r.name || "Rum"))], ord = D.art === "doer" ? "Dør" : D.art === "vindue" ? "Vindue" : D.ydre ? "Ydervæg" : "Væg";
  return R.length === 2 ? `${ord} ${R[0]}/${R[1]}` : R.length ? `${ord} i ${R[0]}` : ord;
}

/** Navnet i en sætning: "vinduet i Stue mod syd", "døren Gang/Bad", "sofaen" → bestemt form for væg, dør og vindue. */
export function bestemt(m, k) { const n = navnAf(m, k), D = del(m, k); let s = n.replace(/^Dør/, "døren").replace(/^Vindue/, "vinduet").replace(/^Ydervæg/, "ydervæggen").replace(/^Væg/, "væggen"); if (s === n) { s = n.replace(/\s*\(.*\)/, ""); s = s.charAt(0).toLowerCase() + s.slice(1); if (D?.art === "moebel" && !/[ ,\d]/.test(s)) s += /toilet$/.test(s) ? "tet" : /(?:bord|skab|kar|klaver|møbel|køkken)$/.test(s) ? "et" : /tæppe$/.test(s) ? "t" : /e$/.test(s) ? "n" : "en"; else if (D?.art === "udhus") s = "udhuset"; else if (D?.art === "skel") s = "skellet"; } if (D?.o && D.ydre && !D.skraa) s += " " + navnAf(m, "w" + D.i).replace("Ydervæg ", ""); return s; }

// ---------------- Mål mellem to ting ----------------
const paaLinje = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)); return [a[0] + dx * t, a[1] + dy * t]; };
/** Korteste vej mellem to figurer (til skrå vægge og skæve skel). */
function kortest(P, Q) { let best = null; const til = (A, B, byt) => { for (const p of A) for (let i = 0; i < B.length; i++) { const q = paaLinje(p, B[i], B[(i + 1) % B.length]), d = Math.hypot(p[0] - q[0], p[1] - q[1]); if (!best || d < best.mm) best = { mm: d, a: byt ? q : p, b: byt ? p : q }; } }; til(P, Q, false); til(Q, P, true); return best; }
/**
 * Mål mellem a og b. maal: "flade" (fra kant til kant) eller "midte" (fra midte til midte).
 * → [{ led: "x" | "y" | "fri", mm, sg (hvilken side b ligger på), a, b (endepunkter til at tegne) }], det bedste først. mm under 0: de overlapper.
 */
export function mellem(m, ka, kb, maal = "flade") {
  const A = del(m, ka), B = del(m, kb); if (!A || !B || ka === kb) return [];
  if (A.skraa || B.skraa) { const q = kortest(A.pts, B.pts); return [{ led: "fri", mm: Math.round(q.mm), sg: 1, a: q.a, b: q.b }]; }
  const ud = [], kun = A.led && B.led ? (A.led === B.led ? A.led : null) : A.led || B.led; if (A.led && B.led && A.led !== B.led) return [];
  const sammeVaeg = A.o && B.o && A.i === B.i;
  for (const led of ["x", "y"]) {
    if (kun && led !== kun) continue; if (sammeVaeg && led !== A.langs) continue;
    const k = I[led], e = 1 - k, ca = (A.b[k] + A.b[k + 2]) / 2, cb = (B.b[k] + B.b[k + 2]) / 2, sg = cb >= ca ? 1 : -1, pa = maal === "midte" ? ca : sg > 0 ? A.b[k + 2] : A.b[k], pb = maal === "midte" ? cb : sg > 0 ? B.b[k] : B.b[k + 2], mm = (pb - pa) * sg;
    const lo = Math.max(A.b[e], B.b[e]), hi = Math.min(A.b[e + 2], B.b[e + 2]), lille = A.b[e + 2] - A.b[e] <= B.b[e + 2] - B.b[e] ? A : B; let t = hi > lo ? (lo + hi) / 2 : (lille.b[e] + lille.b[e + 2]) / 2;
    const O = A.o && A.langs === led ? A : B.o && B.langs === led ? B : null; if (O) { const s = indad(m, O); t = (O.b[e] + O.b[e + 2]) / 2 + s * (O.t + 220); }   // langs en væg: målet står ud for væggen, inde i rummet
    const p = (v) => { const q = [0, 0]; q[k] = v; q[e] = t; return q; }; ud.push({ led, mm: Math.round(mm * 10) / 10, sg, a: p(pa), b: p(pb), over: hi - lo });
  }
  return ud.sort((p, q) => (q.over > 0) - (p.over > 0) || (p.mm < 0) - (q.mm < 0) || (p.over > 0 ? p.mm - q.mm : q.mm - p.mm));
}
/** Hvilken vej er ind i et rum fra en åbning (langs den akse, der går på tværs af væggen)? */
function indad(m, O) { const S = siderAf(m, O), s = S[0] ? 1 : S[1] ? -1 : 1, k = O.langs === "x" ? 1 : 0; return Math.sign((k ? O.g.ny : O.g.nx) * s) || 1; }
/** Målet i én bestemt retning, eller det bedste. */
export const afstand = (m, ka, kb, { led = null, maal = "flade" } = {}) => { const L = mellem(m, ka, kb, maal); return (led ? L.find((q) => q.led === led) : L[0]) || null; };

// ---------------- Flyt en ting præcis så langt ----------------
/** Flyt a langs led med d mm. → { m, k (nøglen bagefter) } eller { fejl }. Vægge tager deres naboer med; døre og vinduer flytter langs væggen. */
export function flytDel(m, k, led, d) {
  const D = del(m, k); if (!D) return { fejl: "Det findes ikke længere på tegningen." }; if (Math.abs(d) < 0.05) return { m, k }; if (D.fast) return { fejl: D.art === "vaeg" ? "Ydervæggene flyttes i stueplanen." : D.art === "moebel" ? "Møblet er låst i møbellagene." : `${D.art === "skel" ? "Skellet" : D.navn} kan ikke flyttes her.` };
  if (D.skraa) return { fejl: "En skrå væg flyttes med grebene i Plan." };
  if (D.art === "moebel") { const n = clone(m), t = n.items.find((q) => "i:" + q.id === k); t[led] = Math.round((t[led] + d) * 10) / 10; const b = boks({ ...D.t, [led]: t[led] }); if ((m.walls || []).some((w) => gennem(w, b) && !gennem(w, D.b))) return { fejl: "Dér står der en væg." }; return { m: n, k }; }
  if (D.o) { if (led !== D.langs) return { fejl: `${D.art === "doer" ? "Døren" : "Vinduet"} sidder i væggen – flyt væggen i stedet.` }; return flytAabninger(m, [[k, d]]); }
  if (led !== D.led) return { fejl: "Væggen kan kun flyttes på tværs." };
  const w = D.w, r = flytVaeg(m, nr(k)[0], [w.x1 + (led === "x" ? d : 0), w.y1 + (led === "y" ? d : 0)], { trin: 0.5 }); if (r.fejl) return r;
  if (Math.abs(r.d - d) > 0.6) return { fejl: "Så langt kan væggen ikke flyttes – der skal være mindst 90 cm til den næste væg." }; return { m: r.m, k: "w" + r.i };
}
const gennem = (w, b) => { const x0 = Math.min(w.x1, w.x2), x1 = Math.max(w.x1, w.x2), y0 = Math.min(w.y1, w.y2), y1 = Math.max(w.y1, w.y2); return x0 < b[2] - 30 && x1 > b[0] + 30 && y0 < b[3] - 30 && y1 > b[1] + 30; };
/** Vægge, der støder til åbningens væg: [[fra, til]] målt langs væggen (deres to flader). */
function tilstoedende(m, i) { const w = m.walls[i], g = wallGeom(w), T = tykkelse(w) / 2, ud = []; m.walls.forEach((v, q) => { if (q === i) return; let h; try { h = wallGeom(v); } catch { return; } if (Math.abs(h.ux * g.ux + h.uy * g.uy) > 0.2) return; const af = [[v.x1, v.y1], [v.x2, v.y2]].map(([x, y]) => (x - w.x1) * g.nx + (y - w.y1) * g.ny); if (Math.min(...af) > T + 60 || Math.max(...af) < -T - 60) return; const s = (v.x1 - w.x1) * g.ux + (v.y1 - w.y1) * g.uy, t = tykkelse(v) / 2; if (s > -t - 60 && s < g.len + t + 60) ud.push([s - t, s + t, q]); }); return ud; }
/** Flyt flere åbninger på én gang: [[nøgle, d langs aksen]]. Tjekker først til sidst, så de kan bytte plads undervejs. */
export function flytAabninger(m, L) {
  const n = clone(m), ramt = new Map(); let ny = null;
  for (const [k, d] of L) { const D = del(m, k); if (!D?.o) return { fejl: "Døren eller vinduet findes ikke længere." }; const o = n.walls[D.i].openings[D.j]; o.pos = Math.round((o.pos + d * (D.langs === "x" ? D.g.ux : D.g.uy)) * 10) / 10; ramt.set(D.i, [...(ramt.get(D.i) || []), o]); ny ||= [D.i, o]; }
  for (const [i, O] of ramt) { const w = n.walls[i], len = wallGeom(w).len, T = tilstoedende(n, i); w.openings.sort((p, q) => p.pos - q.pos);
    for (const o of O) { const a = o.pos - o.width / 2, b = o.pos + o.width / 2; if (a < 50 || b > len - 50) return { fejl: "Det er der ikke plads til på væggen." }; if (w.openings.some((q) => q !== o && Math.abs(q.pos - o.pos) < (q.width + o.width) / 2 + 50)) return { fejl: "Der sidder en anden dør eller et andet vindue i vejen." }; if (T.some(([p, q]) => a < q - 5 && b > p + 5)) return { fejl: "En anden væg støder til dér." }; } }
  return { m: n, k: `o${ny[0]}:${n.walls[ny[0]].openings.indexOf(ny[1])}` };
}
const VAEGT = { moebel: 0, vindue: 1, doer: 2, vaeg: 3, udhus: 8, skel: 9 };
const vaegt = (D) => (D.fast ? 20 : VAEGT[D.art] + (D.ydre && D.art === "vaeg" ? 2 : 0));
/** Den af to, der er lettest at flytte (møbel før vindue før dør før indervæg før ydervæg). */
export const lettest = (m, ka, kb) => { const A = del(m, ka), B = del(m, kb); return vaegt(A) <= vaegt(B) ? [ka, kb] : [kb, ka]; };
/**
 * Sæt afstanden mellem a og b til præcis mm. flyt: "a", "b" eller null (den letteste først). → { m, ka, kb, flyttet, d, tekst } eller { fejl }.
 */
export function saetMellem(m, ka, kb, mm, { led = null, maal = "flade", flyt = null } = {}) {
  const nu = afstand(m, ka, kb, { led, maal }); if (!nu) return { fejl: "De to står vinkelret på hinanden – der er ingen afstand at sætte." }; if (nu.led === "fri") return { fejl: "Skrå vægge og skæve skel kan måles, men afstanden kan ikke skrives endnu." }; if (!Number.isFinite(mm) || mm < 0) return { fejl: "Skriv afstanden i cm, fx 90." };
  const d = mm - nu.mm; if (Math.abs(d) < 0.1) return { m, ka, kb, flyttet: null, d: 0, tekst: "" }; let fejl = null;
  for (const k of flyt === "a" ? [ka] : flyt === "b" ? [kb] : lettest(m, ka, kb)) {
    const r = flytDel(m, k, nu.led, (k === kb ? 1 : -1) * nu.sg * d); if (r.fejl) { fejl ||= r.fejl; continue; }
    const p = k === ka ? r.k : efter(m, r.m, ka), q = k === kb ? r.k : efter(m, r.m, kb), nu2 = p && q && afstand(r.m, p, q, { led: nu.led, maal }); if (!nu2 || Math.abs(nu2.mm - mm) > 1) { fejl ||= "Så langt er der ikke plads."; continue; }
    return { m: r.m, ka: p, kb: q, flyttet: k, d, tekst: `${cmT(mm)} – ${bestemt(m, k)} er flyttet ${cmT(Math.abs(d))}` };
  }
  return { fejl };
}
/** Nøglen til den samme ting, efter at vægge kan have skiftet nummer. */
function efter(m, n, k) { if (k[0] !== "w" && k[0] !== "o") return k; if (m.walls.length === n.walls.length) return k; const D = del(m, k), c = [(D.b[0] + D.b[2]) / 2, (D.b[1] + D.b[3]) / 2]; let best = null; n.walls.forEach((w, i) => { const ks = k[0] === "w" ? ["w" + i] : (w.openings || []).map((_, j) => `o${i}:${j}`); for (const q of ks) { const E = del(n, q); if (!E || E.art !== D.art) continue; const e = Math.hypot((E.b[0] + E.b[2]) / 2 - c[0], (E.b[1] + E.b[3]) / 2 - c[1]); if (!best || e < best.e) best = { k: q, e }; } }); return best?.k || null; }

// ---------------- De nærmeste naboer: hvor langt er der til det, der står omkring? ----------------
const RETN = { x: { 1: "øst", [-1]: "vest" }, y: { 1: "nord", [-1]: "syd" } };
/**
 * Alle afstande, der betyder noget for det valgte: { k (den anden ting), navn, retning, led, sg, mm, a, b, kan }.
 * Et møbel: nærmeste væg og nærmeste møbel til hver side. En åbning: væggen eller åbningen til hver side og det, den ser på. En væg: de parallelle vægge og skellet.
 */
export function naboer(m, k) {
  const D = del(m, k); if (!D || D.skraa) return []; const ud = [], alle = [...(m.walls || []).map((_, i) => "w" + i), ...synlige(m).filter((t) => CATALOG[t.type] && !LAG.test(t.type)).map((t) => "i:" + t.id)].filter((q) => q !== k);
  const add = (kb, led) => { const q = afstand(m, k, kb, { led }); if (!q || q.mm < -5) return null; const x = { k: kb, navn: navnAf(m, kb), retning: RETN[q.led]?.[q.sg] || "", ...q, mm: Math.max(0, q.mm), kan: q.led !== "fri" }; ud.push(x); return x; };
  const naermest = (K, led, sg, art, tol = 30) => { let best = null; const kk = I[led], e = 1 - kk; for (const kb of K) { const B = del(m, kb); if (!B || B.skraa || B.art !== art || (B.led && B.led !== led)) continue; if (Math.min(D.b[e + 2], B.b[e + 2]) - Math.max(D.b[e], B.b[e]) < tol) continue; const d = sg > 0 ? B.b[kk] - D.b[kk + 2] : D.b[kk] - B.b[kk + 2]; if (d < -20 || (best && d >= best.d)) continue; best = { k: kb, d }; } return best; };
  if (D.art === "moebel") for (const led of ["y", "x"]) for (const sg of [1, -1]) { const v = naermest(alle, led, sg, "vaeg"), i = naermest(alle, led, sg, "moebel"); if (i && i.d < (v?.d ?? Infinity)) add(i.k, led); if (v) add(v.k, led); }
  if (D.o) { const led = D.langs, kk = I[led], T = tilstoedende(m, D.i);
    for (const sg of [-1, 1]) { const S = sg * (led === "x" ? D.g.ux : D.g.uy); let best = null; const kant = D.o.pos + (S * D.o.width) / 2;
      for (const [a, b, q] of T) { const d = S > 0 ? a - kant : kant - b; if (d >= -20 && (!best || d < best.d)) best = { k: "w" + q, d }; } D.w.openings.forEach((o, j) => { if (j === D.j) return; const d = S > 0 ? o.pos - o.width / 2 - kant : kant - o.pos - o.width / 2; if (d >= -20 && (!best || d < best.d)) best = { k: `o${D.i}:${j}`, d }; }); if (best) add(best.k, led); }
    void kk; const tv = led === "x" ? "y" : "x"; for (const sg of [1, -1]) { const v = naermest(alle.filter((q) => q !== "w" + D.i), tv, sg, "vaeg", 100), i = naermest(alle, tv, sg, "moebel", 100); if (i && i.d < (v?.d ?? Infinity)) add(i.k, tv); else if (v && v.d < 15000) add(v.k, tv); } }
  if (D.art === "vaeg") { const kk = I[D.led], e = 1 - kk; for (const sg of [1, -1]) { // væggen kan have flere naboer på samme side (et rum ad gangen)
      const L = alle.filter((q) => q[0] === "w").map((q) => ({ q, B: del(m, q) })).filter(({ B }) => B && !B.skraa && B.led === D.led && Math.min(D.b[e + 2], B.b[e + 2]) - Math.max(D.b[e], B.b[e]) > 300).map(({ q, B }) => ({ q, B, d: sg > 0 ? B.b[kk] - D.b[kk + 2] : D.b[kk] - B.b[kk + 2] })).filter((z) => z.d > 0).sort((p, q) => p.d - q.d), daekket = [];
      for (const { q, B, d } of L) { const lo = Math.max(D.b[e], B.b[e]), hi = Math.min(D.b[e + 2], B.b[e + 2]), fri = [lo, (lo + hi) / 2, hi].some((t, n) => !daekket.some(([a, b]) => t + (n ? (n > 1 ? -80 : 0) : 80) > a && t + (n ? (n > 1 ? -80 : 0) : 80) < b)); if (!fri || (daekket.length && d > 12000)) continue; daekket.push([lo, hi]); if (add(q, D.led) && daekket.length >= 3) break; } } }
  // Skellet for ydervægge og åbninger i dem: det nærmeste
  if (D.ydre && m.site?.grundPts?.length > 2) { let best = null; m.site.grundPts.forEach((_, i) => { const q = kortest(D.pts, del(m, "s" + i).pts); if (!best || q.mm < best.mm) best = { k: "s" + i, ...q }; }); if (best) ud.push({ k: best.k, navn: "Skellet", retning: "", led: "fri", sg: 1, mm: Math.round(best.mm), a: best.a, b: best.b, kan: false }); }
  return ud;
}
/** Hvad ligger under fingeren af det, der kun kan måles til: skellet eller et udhus? Nøgle eller null. */
export function fastVed(m, p, tol = 200) { let best = null; (m.site?.grundPts || []).forEach((_, i) => { const D = del(m, "s" + i); if (!D) return; const q = paaLinje(p, ...D.pts), d = Math.hypot(p[0] - q[0], p[1] - q[1]); if (d <= tol && (!best || d < best.d)) best = { k: "s" + i, d }; }); if (best) return best.k; const u = (m.site?.udhuse || []).findIndex((h) => { const b = kasse(h.pts); return p[0] > b[0] && p[0] < b[2] && p[1] > b[1] && p[1] < b[3]; }); return u >= 0 ? "u" + u : null; }
