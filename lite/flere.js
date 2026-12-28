// Flere valgte på én gang i planen: hvad ligger under fingeren, vælg alle af en slags, flyt (naboer strækkes med), ret, stil på linje og fordel.
// Nøgler: "w3" væg, "o3:1" dør/vindue (væg:nummer), "i:abc" møbel, "d:abc" streg eller note. Rene funktioner.
import * as SK from "./skema.js";
import { wallGeom } from "./cad.js";
import { addOpening } from "./cad-edit.js";
import { itemBox } from "./cad-items.js";
import { boks, laast, synlige } from "./detalje.js";
import { laast as moebelLaast, synlige as synligeMoebler } from "./moebel-lag.js";
/** Møbler, der kan vælges: ikke skjulte og ikke låste. */
const frie = (m) => synligeMoebler(m).filter((t) => !moebelLaast(m, t));

const clone = (x) => JSON.parse(JSON.stringify(x));
const geo = (w) => { try { return wallGeom(w); } catch { return null; } };
export const art = (k) => ({ w: "vaeg", o: "aabning", i: "moebel", d: "streg" })[k[0]];
const oNr = (k) => k.slice(1).split(":").map(Number);
export const findes = (m, k) => (k[0] === "w" ? !!m.walls?.[+k.slice(1)] : k[0] === "o" ? !!m.walls?.[oNr(k)[0]]?.openings?.[oNr(k)[1]] : k[0] === "d" ? (m.detalje || []).some((e) => "d:" + e.id === k) : (m.items || []).some((t) => "i:" + t.id === k));

/** Hvad ligger i punktet? tol = fingerens bredde i mm. Selve muren vinder over møblet; ved siden af muren vinder møblet. */
export function ved(m, [x, y], tol = 100) {
  let bedst = null;
  (m.walls || []).forEach((w, i) => { const g = geo(w); if (!g) return; const s = (x - w.x1) * g.ux + (y - w.y1) * g.uy, d = Math.abs((x - w.x1) * g.nx + (y - w.y1) * g.ny), t = (w.thickness || 300) / 2; if (s < -t - tol || s > g.len + t + tol || d > t + tol) return;
    const j = (w.openings || []).findIndex((o) => Math.abs(s - o.pos) <= o.width / 2), e = Math.max(0, d - t) + Math.max(0, -s - t, s - g.len - t); if (!bedst || e < bedst.e) bedst = { k: j >= 0 ? `o${i}:${j}` : "w" + i, e }; });
  if (bedst && bedst.e <= 20) return bedst.k;
  const I = (pad) => frie(m).map((t) => ({ t, b: itemBox(t) })).filter(({ b }) => x >= b.x0 - pad && x <= b.x1 + pad && y >= b.y0 - pad && y <= b.y1 + pad).sort((p, q) => p.t.w * p.t.d - q.t.w * q.t.d)[0];   // det mindste øverst: stolen før tæppet
  const inde = I(0) || (bedst ? null : I(tol)); return inde ? "i:" + inde.t.id : bedst?.k || "";
}
/** Vælg alle af en slags. */
export function alle(m, slags) {
  const ud = new Set(); (m.walls || []).forEach((w, i) => { if (slags === "alt" || slags === "vaegge" || (slags === "yder" && w.type !== "int") || (slags === "inder" && w.type === "int")) ud.add("w" + i); (w.openings || []).forEach((o, j) => { if ((slags === "doere" && o.type === "door") || (slags === "vinduer" && o.type !== "door")) ud.add(`o${i}:${j}`); }); });
  if (slags === "alt" || slags === "moebler") for (const t of frie(m)) ud.add("i:" + t.id); if (slags === "alt" || slags === "streger") for (const e of synlige(m)) if (!laast(m, e.id)) ud.add("d:" + e.id); return ud;
}
/** Alle, der ligner det valgte: samme møbeltype, samme slags dør/vindue, samme vægtype og tykkelse, samme slags streg på samme lag. */
export function ligner(m, valgt) {
  const S = new Set(), n = (k) => { if (k[0] === "w") { const w = m.walls[+k.slice(1)]; return `w${w.type}${Math.round(w.thickness || 0)}`; } if (k[0] === "o") { const [i, j] = oNr(k), o = m.walls[i].openings[j]; return `o${o.type}${o.style || ""}`; } if (k[0] === "i") { const t = m.items.find((q) => "i:" + q.id === k); return `i${t.type}${t.navn || ""}`; } const e = m.detalje.find((q) => "d:" + q.id === k); return `d${e.k}${e.lag || ""}`; };
  for (const k of valgt) if (findes(m, k)) S.add(n(k)); const A = new Set([...alle(m, "alt"), ...alle(m, "doere"), ...alle(m, "vinduer")]); return new Set([...A].filter((k) => S.has(n(k))));
}
/** Møbler (og streger), der står inde i de samme rum som det valgte – eller i det givne rum. */
export function iRum(m, r) { const inde = (x, y) => (r.rects?.length ? r.rects : [r.bbox]).some((q) => x > q.x0 && x < q.x1 && y > q.y0 && y < q.y1), s = new Set(); for (const t of frie(m)) if (inde(t.x, t.y)) s.add("i:" + t.id); for (const e of synlige(m)) { const b = boks(e); if (inde((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2)) s.add("d:" + e.id); } return s; }

const tjekLaas = (m, valgt) => { for (const k of valgt) if (k[0] === "d" && laast(m, k.slice(2))) throw new Error("En af stregerne ligger på et låst lag."); };
/** Flyt eller kopiér det valgte. Vægge, der støder op til en valgt væg, strækkes med, så hjørner og rum bliver ved med at være lukkede. Døre og vinduer glider langs deres væg. */
export function flyt(m, valgt, dx, dy, { kopi = false, loes = false } = {}) {
  const O = [...valgt].filter((k) => k[0] === "o"), W = new Set([...valgt].filter((k) => k[0] === "w").map((k) => +k.slice(1))), rest = new Set([...valgt].filter((k) => k[0] !== "o")); if (!valgt.size) throw new Error("Vælg noget først."); if (!kopi) tjekLaas(m, valgt);
  let n, nye; if (rest.size) ({ m: n, valgt: nye } = SK.flytValgte(m, rest, dx, dy, { kopi })); else { n = clone(m); nye = new Set(); }
  if (!kopi && !loes) for (const [i, u] of (m.walls || []).entries()) { if (W.has(i) || !W.size) continue; const g = geo(u); if (!g) continue; const k = Math.round(dx * g.ux + dy * g.uy); if (!k) continue;
    const paa = (x, y) => [...W].some((q) => { const w = m.walls[q], h = w && geo(w); if (!h) return false; const s = (x - w.x1) * h.ux + (y - w.y1) * h.uy, d = Math.abs((x - w.x1) * h.nx + (y - w.y1) * h.ny), t = (w.thickness || 300) / 2 + 30; return d <= t && s >= -t && s <= h.len + t; });
    const a = paa(u.x1, u.y1), b = paa(u.x2, u.y2); if (!a && !b) continue; const v = n.walls[i], L = g.len + (b ? k : 0) - (a ? k : 0); if (L < 200) throw new Error("Så langt kan det ikke flyttes – en væg ville forsvinde.");
    if (a) { v.x1 = Math.round(u.x1 + g.ux * k); v.y1 = Math.round(u.y1 + g.uy * k); for (const o of v.openings || []) o.pos -= k; } if (b) { v.x2 = Math.round(u.x2 + g.ux * k); v.y2 = Math.round(u.y2 + g.uy * k); }
    if ((v.openings || []).some((o) => o.pos - o.width / 2 < 40 || o.pos + o.width / 2 > L - 40)) throw new Error("En dør eller et vindue er i vejen."); }
  const flyttet = [];
  for (const k of O) { const [i, j] = oNr(k), w = m.walls[i], o = w?.openings?.[j], g = w && geo(w); if (!o || !g) continue; if (W.has(i)) { if (!kopi) flyttet.push([i, n.walls[i].openings[j]]); continue; }
    if (kopi) { let ok = false; for (const f of [1, -1, 2, -2, 3, -3]) { try { const { pos, ...x } = o; n = addOpening(n, i, pos + f * (o.width + 200), o.type, clone(x)); ok = true; const q = n.walls[i].openings.find((c) => Math.abs(c.pos - (pos + f * (o.width + 200))) < 2); if (q) flyttet.push([i, q]); break; } catch {} } if (!ok) throw new Error("Der er ikke plads til en kopi på væggen."); }
    else { const q = n.walls[i].openings[j]; q.pos = Math.round(q.pos + dx * g.ux + dy * g.uy); flyttet.push([i, q]); } }
  for (const i of new Set(flyttet.map(([q]) => q))) { const w = n.walls[i], g = geo(w), S = [...w.openings].sort((p, q) => p.pos - q.pos); S.forEach((o, q) => { if (o.pos - o.width / 2 < 40 || o.pos + o.width / 2 > g.len - 40) throw new Error("En dør eller et vindue når ud over væggens ende."); if (q && o.pos - S[q - 1].pos < (o.width + S[q - 1].width) / 2 + 40) throw new Error("To åbninger ville ligge oven i hinanden."); }); w.openings = S; }
  // kopier i flere omgange kan have fået nye objekter – find dem igen på plads og bredde
  for (const [i, o] of flyttet) { const j = n.walls[i].openings.findIndex((q) => q === o || (q.pos === o.pos && q.width === o.width)); if (j >= 0) nye.add(`o${i}:${j}`); }
  return { m: n, valgt: nye };
}
export function slet(m, valgt) { tjekLaas(m, valgt); const n = clone(m); for (const [i, w] of n.walls.entries()) if (w.openings) w.openings = w.openings.filter((_, j) => !valgt.has(`o${i}:${j}`)); const r = SK.sletValgte(n, valgt); if (m.walls?.length && !r.walls.length) throw new Error("Der skal være mindst én væg tilbage. Vil du starte forfra, så vælg Tegn noget nyt."); return r; }
export const drej = (m, valgt) => { tjekLaas(m, valgt); const v = new Set([...valgt].filter((k) => k[0] !== "o")); if (!v.size) throw new Error("Døre og vinduer drejes ikke – de følger væggen."); return SK.drejValgte(m, v); };

/** Felter, der kan rettes på alle valgte af samme slags: [{ art, navn, antal, felter: [{ k, navn, v (fælles værdi eller ""), valg? }] }]. */
export function felter(m, valgt) {
  const ud = [], F = { w: ["vaegge", "vægge", ["thickness", "h", "baerende"]], o: ["aabninger", "døre/vinduer", ["width", "height", "sill"]], i: ["inventar", "møbler", ["w", "d", "z", "rot"]] };
  for (const [b, [skema, navn, K]] of Object.entries(F)) { const ids = [...valgt].filter((k) => k[0] === b && findes(m, k)); if (!ids.length) continue; const S = new Set(ids), R = SK.raekker(m, skema).filter((r) => S.has(r.id)); ud.push({ art: b, skema, navn, ids, felter: K.map((k) => { const c = SK.SKEMAER[skema].kol.find((q) => q.k === k), v = [...new Set(R.map((r) => String(r[k])))]; return { k, navn: c.navn, valg: c.valg, v: v.length === 1 ? v[0] : "", flere: v.length > 1 }; }) }); }
  return ud;
}
/** Stil møbler og streger på linje: v, h (venstre/højre kant), t, b (øverst/nederst), cx, cy (midte) – eller fordel dem jævnt: fx, fy. */
export function juster(m, valgt, hvordan) {
  tjekLaas(m, valgt); const n = clone(m), D = [...valgt].map((k) => { if (k[0] === "i") { const t = n.items.find((q) => "i:" + q.id === k); return t && { b: itemBox(t), flyt: (x, y) => { t.x = Math.round(t.x + x); t.y = Math.round(t.y + y); } }; } if (k[0] === "d") { const e = n.detalje.find((q) => "d:" + q.id === k); return e && { b: boks(e), flyt: (x, y) => flytE(e, x, y) }; } return null; }).filter(Boolean);
  const fordel = hvordan[0] === "f"; if (D.length < (fordel ? 3 : 2)) throw new Error(fordel ? "Vælg mindst tre møbler for at fordele dem." : "Vælg mindst to møbler for at stille dem på linje.");
  const x0 = Math.min(...D.map((q) => q.b.x0)), x1 = Math.max(...D.map((q) => q.b.x1)), y0 = Math.min(...D.map((q) => q.b.y0)), y1 = Math.max(...D.map((q) => q.b.y1));
  if (fordel) { const a = hvordan === "fx" ? ["x0", "x1"] : ["y0", "y1"], S = [...D].sort((p, q) => p.b[a[0]] + p.b[a[1]] - q.b[a[0]] - q.b[a[1]]), lo = S[0].b[a[0]], hi = Math.max(...S.map((q) => q.b[a[1]])), luft = (hi - lo - S.reduce((s, q) => s + q.b[a[1]] - q.b[a[0]], 0)) / (S.length - 1); let c = lo; for (const q of S) { const d = c - q.b[a[0]]; hvordan === "fx" ? q.flyt(d, 0) : q.flyt(0, d); c += q.b[a[1]] - q.b[a[0]] + luft; } return n; }
  for (const { b, flyt: f } of D) f(...({ v: [x0 - b.x0, 0], h: [x1 - b.x1, 0], t: [0, y1 - b.y1], b: [0, y0 - b.y0], cx: [(x0 + x1 - b.x0 - b.x1) / 2, 0], cy: [0, (y0 + y1 - b.y0 - b.y1) / 2] }[hvordan] || [0, 0])); return n;
}
const flytE = (e, dx, dy) => { const g = ([x, y]) => [Math.round(x + dx), Math.round(y + dy)]; e.pts = e.pts.map(g); if (e.flader) e.flader = e.flader.map((f) => f.map(g)); };
/** "3 møbler, 2 vægge" */
export function tekst(valgt) { const N = { w: ["væg", "vægge"], o: ["dør/vindue", "døre/vinduer"], i: ["møbel", "møbler"], d: ["streg/note", "streger/noter"] }; return Object.entries(N).map(([b, [en, fl]]) => { const n = [...valgt].filter((k) => k[0] === b).length; return n ? `${n} ${n === 1 ? en : fl}` : ""; }).filter(Boolean).join(", "); }
