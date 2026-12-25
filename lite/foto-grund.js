// Det, der hører til huset på billederne ud over selve huset: trapper, udhuse, carport, terrasse, indkørsel, solceller, ovenlys og skorsten.
// Alt kommer fra tegningen. Udhuse fra kortet har rigtig form og plads, men højden er skønnet, fordi kortet ikke kender den.
import { bounds } from "./cad.js";
import { addonPlacements } from "./design.js";
import { itemsOn, stairDir, stairRise, stairSteps } from "./levels.js";
import { siteParts, UDEMAT } from "./site-elements.js";
import { havebord, havemoebler } from "./udeareal.js";

const BOX = [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]], JORD = -150;
const boks = (x0, y0, z0, x1, y1, z1) => ({ pts: [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], faces: BOX });
const midt = (x, y, w, d, z0, z1) => boks(x - w / 2, y - d / 2, z0, x + w / 2, y + d / 2, z1);
const ram = (P) => ({ x0: Math.min(...P.map((p) => p[0])), y0: Math.min(...P.map((p) => p[1])), x1: Math.max(...P.map((p) => p[0])), y1: Math.max(...P.map((p) => p[1])) });

/** Trapperne på én etage som trin og vanger (mm). */
export function trapper(m, k, z) {
  const ud = [], n = stairSteps(stairRise(m, k)); for (const t of itemsOn(m, k)) { if (t.type !== "trappe") continue; const w = t.w || 900, d = t.d || 3000, rise = stairRise(m, k) / n, [vx, vy] = stairDir(t);
    // langs = trappens løb, tvaers = dens bredde; samme retning som i 3D
    const P = (langs, tvaers, h) => [t.x + vx * langs - vy * tvaers, t.y + vy * langs + vx * tvaers, z + h], kasse = (l0, l1, t0, t1, h0, h1, s = 0) => ud.push({ pts: [P(l0, t0, h0), P(l1, t0, h0 + s), P(l1, t1, h0 + s), P(l0, t1, h0), P(l0, t0, h1), P(l1, t0, h1 + s), P(l1, t1, h1 + s), P(l0, t1, h1)], faces: BOX });
    for (let i = 0; i < n; i++) kasse(-d / 2 + (i * d) / n - 15, -d / 2 + ((i + 1) * d) / n, -w / 2 + 41, w / 2 - 41, rise * (i + 1) - 40, rise * (i + 1));
    for (const s of [-1, 1]) kasse(-d / 2, d / 2, Math.min(s * (w / 2 - 40), (s * w) / 2), Math.max(s * (w / 2 - 40), (s * w) / 2), rise - 220, rise + 60, rise * (n - 1)); }
  return ud;
}

/** Tagets overside lige under et punkt (mm): { z, n } eller null. T = trekanter [[a, b, c]] i mm. */
export function tagUnder(T, x, y) {
  let bedst = null; for (const [a, b, c] of T) { const D = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]); if (Math.abs(D) < 1) continue; const u = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (y - c[1])) / D, v = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (y - c[1])) / D; if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) continue; const z = u * a[2] + v * b[2] + (1 - u - v) * c[2]; if (!bedst || z > bedst.z) { const e = b.map((q, i) => q - a[i]), f = c.map((q, i) => q - a[i]); let n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]]; const L = Math.hypot(...n) * (n[2] < 0 ? -1 : 1); bedst = { z, n: n.map((q) => q / L) }; } }
  return bedst;
}
// En plade, der ligger på tagfladen. null, hvis den ikke kan ligge fladt dér (hænger ud over kant, kip eller skotrende)
function paaTag(T, x, y, w, d, h0, h1) {
  const t = tagUnder(T, x, y); if (!t) return null; const { n } = t, l = Math.hypot(n[0], n[1]), u = l < 0.01 ? [1, 0, 0] : [-n[1] / l, n[0] / l, 0], v = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]], P = (a, b, h) => [x, y, t.z].map((q, i) => q + u[i] * a + v[i] * b + n[i] * h), H = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  for (const [a, b] of H) { const p = P((a * w) / 2, (b * d) / 2, 0), s = tagUnder(T, p[0], p[1]); if (!s || Math.abs(s.z - p[2]) > 40) return null; }
  return { pts: [...H.map(([a, b]) => P((a * w) / 2, (b * d) / 2, h0)), ...H.map(([a, b]) => P((a * w) / 2, (b * d) / 2, h1))], faces: BOX };
}

/**
 * Alt på grunden og på taget. m0 = modellen, m = etagerne sat oven på hinanden, T = tagets trekanter (mm).
 * ud: { ting: [[materiale, form]], mat, spaerrer (kasser i mm, som kameraet skal gå uden om), naer (hører med i billedet), haard, koersel, terrasse, mangler }.
 */
export function grundTing(m0, m, T, THREE) {
  const ting = [], spaerrer = [], naer = [], haard = [], koersel = [], egne = [], mangler = []; let terrasse = false;
  const mat = { traeterrasse: { art: "g_planke", farve: "#a07f58", b: 0.145, l: 4, ude: true }, skur: { art: "boardV", farve: "#7d7468", ude: true }, udtag: { art: "lak", farve: "#3a3d40", ru: 0.85, ude: true }, stolpe: { art: "lak", farve: "#4a4744", ru: 0.7, ude: true }, solcelle: { art: "lak", farve: "#0d1626", ru: 0.08, ude: true }, ramme: { art: "lak", farve: "#23272c", ru: 0.5, ude: true }, alu: { art: "metal", farve: "#9aa0a5", ru: 0.35, ude: true }, skorsten: { art: "lak", farve: "#2d3238", ru: 0.5, ude: true }, ovenlys: { art: "lak", farve: "#26323d", ru: 0.03, ude: true } };
  const brugt = new Set(), add = (navn, s) => { brugt.add(navn); ting.push([navn, s]); }, farvet = (hex) => { const n = `ude_${hex}`; mat[n] ??= { art: "lak", farve: hex, ru: 0.5, ude: true }; return n; };
  // Udhuse fra kortet eller luftfotoet
  for (const u of m0.site?.udhuse || []) {
    let P = (u.pts || []).filter((p) => Number.isFinite(p?.[0]) && Number.isFinite(p?.[1])).map(([x, y]) => [x, y]); if (P.length > 1 && Math.hypot(P[0][0] - P.at(-1)[0], P[0][1] - P.at(-1)[1]) < 5) P = P.slice(0, -1); if (P.length < 3) continue;
    const type = u.type || "", aaben = /carport|overdækning/i.test(type), hus = /drivhus/i.test(type), H = u.hus ? 3000 : /garage/i.test(type) ? 2500 : aaben ? 2300 : 2200, b = ram(P), cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2, n = P.length;
    let F; try { F = THREE.ShapeUtils.triangulateShape(P.map((p) => new THREE.Vector2(p[0], p[1])), []); } catch { continue; }
    const klods = (Q, z0, z1) => ({ pts: [...Q.map((p) => [...p, z0]), ...Q.map((p) => [...p, z1])], faces: [...F.map((f) => [f[2], f[1], f[0]]), ...F.map((f) => f.map((i) => i + n)), ...Q.map((_, i) => [i, (i + 1) % n, ((i + 1) % n) + n, i + n])] }), stoer = (e) => P.map(([x, y]) => { const l = Math.hypot(x - cx, y - cy) || 1; return [x + ((x - cx) / l) * e, y + ((y - cy) / l) * e]; });
    if (aaben) { for (const [x, y] of stoer(-120)) add("stolpe", midt(x, y, 100, 100, JORD, H - 151)); add("udtag", klods(P, H - 150, H)); }
    else if (hus) { add("glas", klods(P, JORD + 1, H)); for (const [x, y] of P) add("alu", midt(x, y, 45, 45, JORD, H + 5)); }
    else { add("skur", klods(P, JORD, H)); add("udtag", klods(stoer(140), H + 1, H + 110)); }
    spaerrer.push({ ...b, h: H, aaben }); if (!aaben) haard.push(b);
  }
  // Terrasse og indkørsel, som er lagt på grunden
  const ude = (e, z) => { const n = `ude_${e.mat}`, M = UDEMAT[e.mat]; mat[n] ??= { ...M.foto, ude: true }; add(n, boks(e.x0, e.y0, z - 260, e.x1, e.y1, z)); haard.push({ x0: e.x0, y0: e.y0, x1: e.x1, y1: e.y1 }); }, deck = (x0, y0, x1, y1) => { terrasse = true; add("traeterrasse", boks(x0, y0, JORD, x1, y1, -20)); haard.push({ x0, y0, x1, y1 }); };
  for (const e of siteParts(m0)) if (UDEMAT[e.mat]) { const t = e.type === "terrasse"; ude(e, t ? -20 : -104); if (t) { terrasse = true; const b = havebord(e); if (b) { mat.havetrae = { art: "moebeltrae", farve: "#8f6a45", ru: 0.6, ude: true }; for (const q of havemoebler(b)) add("havetrae", boks(...q)); } } else egne.push(e.type); } else if (e.type === "terrasse") deck(e.x0, e.y0, e.x1, e.y1); else koersel.push({ x0: e.x0, y0: e.y0, x1: e.x1, y1: e.y1 });
  // Tilvalg
  const ext = (m.walls || []).filter((w) => w.type !== "int"); let A = []; try { A = addonPlacements(m, bounds(m), (ext[0]?.thickness || 300) / 2); } catch {}
  const loft = m.wallHeight || 2600; let sol = 0, vindue = 0;
  for (const p of A) {
    const b = { x0: p.x - p.w / 2, y0: p.y - p.d / 2, x1: p.x + p.w / 2, y1: p.y + p.d / 2 };
    if (p.kind === "pv") { const r = paaTag(T, p.x, p.y, p.w, p.d, 15, 48), c = r && paaTag(T, p.x, p.y, p.w - 40, p.d - 40, 40, 52); if (c) { add("ramme", r); add("solcelle", c); } else sol++; }
    else if (p.kind === "skylight") { const r = paaTag(T, p.x, p.y, p.w, p.d, -20, 90), c = r && paaTag(T, p.x, p.y, p.w - 120, p.d - 120, 60, 98); if (c) { add("skorsten", r); add("ovenlys", c); } else vindue++; }
    else if (p.kind === "chimney") { const t = tagUnder(T, p.x, p.y); add("skorsten", midt(p.x, p.y, p.w, p.d, loft + 60, t ? t.z + 1000 : p.z + p.h)); }
    else if (p.kind === "deck") deck(b.x0, b.y0, b.x1, b.y1);
    else if (p.kind === "canopy") { add("glas", { pts: [[b.x0, b.y0, p.z + 60], [b.x1, b.y0, p.z + 60], [b.x1, b.y1, p.z + 60], [b.x0, b.y1, p.z + 60]], faces: [[0, 1, 2, 3]] }); add("stolpe", boks(b.x0, b.y0, p.z - 60, b.x1, b.y0 + 90, p.z + 50)); for (const x of [b.x0, b.x1 - 90]) { add("stolpe", boks(x, b.y0 + 91, p.z - 60, x + 90, b.y1, p.z + 50)); add("stolpe", boks(x + 1, b.y0 + 1, JORD, x + 89, b.y0 + 89, p.z - 61)); } naer.push({ ...b, h: p.z }); }
    else if (p.kind === "carport") { add("udtag", boks(b.x0, b.y0, p.h, b.x1, b.y1, p.h + 180)); for (const x of [b.x0 + 45, b.x1 - 155]) for (const y of [b.y0 + 45, b.y1 - 155]) add("stolpe", boks(x, y, JORD, x + 110, y + 110, p.h - 1)); koersel.push({ x0: b.x0, y0: b.y0 - 3000, x1: b.x1, y1: b.y1 }); naer.push({ ...b, h: p.h + 180 }); spaerrer.push({ ...b, h: p.h + 180, aaben: true }); }
    else { add(farvet(p.color || "#cccccc"), midt(p.x, p.y, p.w, p.d, JORD, p.z + p.h)); haard.push(b); naer.push({ ...b, h: p.h }); }
  }
  if (sol) mangler.push(`${sol} ${sol === 1 ? "solcelle" : "solceller"} er der ikke plads til på tagfladen`); if (vindue) mangler.push(`${vindue} ovenlys er der ikke plads til på tagfladen`);
  return { ting, mat: Object.fromEntries(Object.entries(mat).filter(([k]) => brugt.has(k))), spaerrer, naer, haard, koersel, egne, terrasse, mangler };
}

/** Hvor mange af husets punkter er skjult bag et udhus, set fra pos (m)? Tæller 100, hvis kameraet står inde i et. */
export function skjult(pos, hus, spaerrer) {
  const M = [[(hus.x0 + hus.x1) / 2, (hus.y0 + hus.y1) / 2], [hus.x0, hus.y0], [hus.x1, hus.y0], [hus.x1, hus.y1], [hus.x0, hus.y1]]; let s = 0;
  for (const b0 of spaerrer) { const b = { x0: b0.x0 / 1000 - 0.3, y0: b0.y0 / 1000 - 0.3, x1: b0.x1 / 1000 + 0.3, y1: b0.y1 / 1000 + 0.3 }; if (pos[2] > b0.h / 1000 + 2) continue; if (pos[0] > b.x0 && pos[0] < b.x1 && pos[1] > b.y0 && pos[1] < b.y1) { s += 100; continue; }
    for (const q of M) { let a = 0, e = 1; for (const [i, lo, hi] of [[0, b.x0, b.x1], [1, b.y0, b.y1]]) { const d = q[i] - pos[i]; if (Math.abs(d) < 1e-9) { if (pos[i] < lo || pos[i] > hi) e = -1; continue; } const t0 = (lo - pos[i]) / d, t1 = (hi - pos[i]) / d; a = Math.max(a, Math.min(t0, t1)); e = Math.min(e, Math.max(t0, t1)); } if (a < e && a < 0.97) s += b0.aaben ? 0.5 : 1; } }
  return s;
}
