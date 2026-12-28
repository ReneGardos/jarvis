// Funktioner på det valgte, med mål der kan skrives, og et billede af resultatet før man siger ja: flyt, kopiér, drej, spejl, stræk, parallel og gør ens.
// Hver funktion tager modellen og returnerer { m, valgt, tekst }. Rene funktioner.
import { r3, wallGeom } from "./cad.js";
import { iPolygon } from "./fri-form.js";
import { offsetWall } from "./cad-edit.js";
import { boks, kontur, laast } from "./detalje.js";
import * as FL from "./flere.js";

const clone = (x) => JSON.parse(JSON.stringify(x)), uid = () => Math.random().toString(36).slice(2, 9), geo = (w) => { try { return wallGeom(w); } catch { return null; } }, r0 = Math.round;
export const FUNK = { flyt: "Flyt", kopi: "Kopiér", drej: "Drej", spejl: "Spejl", straek: "Stræk", parallel: "Parallel", ens: "Gør ens" };
const m2 = (dx, dy) => (dx && dy ? `${Math.abs(dx)} × ${Math.abs(dy)} mm` : `${Math.abs(dx || dy)} mm`);
const tjek = (m, valgt) => { if (!valgt?.size) throw new Error("Vælg noget først."); if (m._level && [...valgt].some((k) => k[0] === "w" && m.walls[+k.slice(1)]?.type !== "int")) throw new Error("Ydervæggene er fælles for alle etager. Ret dem i stueplanet."); };
const laaste = (m, valgt) => { if ([...valgt].some((k) => k[0] === "d" && laast(m, k.slice(2)))) throw new Error("En af stregerne ligger på et låst lag."); };

/** Midten af det valgte. */
export function midte(m, valgt) { const P = []; for (const k of valgt) { if (k[0] === "w" || k[0] === "o") { const w = m.walls[+k.slice(1).split(":")[0]]; if (w) P.push([w.x1, w.y1], [w.x2, w.y2]); } else if (k[0] === "i") { const t = m.items.find((q) => "i:" + q.id === k); if (t) P.push([t.x, t.y]); } else { const e = m.detalje.find((q) => "d:" + q.id === k); if (e) { const b = boks(e); P.push([b.x0, b.y0], [b.x1, b.y1]); } } } if (!P.length) return [0, 0]; const X = P.map((p) => p[0]), Y = P.map((p) => p[1]); return [r0((Math.min(...X) + Math.max(...X)) / 2), r0((Math.min(...Y) + Math.max(...Y)) / 2)]; }

export function flyt(m, valgt, dx, dy, { naboer = true } = {}) { tjek(m, valgt); const r = FL.flyt(m, valgt, r0(dx), r0(dy), { loes: !naboer }); return { ...r, tekst: `Flyttet ${m2(r0(dx), r0(dy))}` }; }
export function kopi(m, valgt, dx, dy, antal = 1) {
  if (!valgt?.size) throw new Error("Vælg noget først."); if (!dx && !dy) throw new Error("Hvor langt væk skal kopien stå?"); if (!(antal >= 1 && antal <= 50)) throw new Error("Antallet skal være mellem 1 og 50."); if (m._level) tjek(m, valgt);
  let n = m; const ud = new Set(); for (let q = 1; q <= antal; q++) { const r = FL.flyt(n, valgt, r0(dx * q), r0(dy * q), { kopi: true }); n = r.m; for (const k of r.valgt) ud.add(k); } return { m: n, valgt: ud, tekst: antal > 1 ? `${antal} kopier, ${m2(r0(dx), r0(dy))} imellem` : "Kopieret" };
}
/** Fælles for drej og spejl: P(x, y) flytter et punkt, rot(grader) giver møblets nye drejning. */
function omform(m, valgt, P, rot, { kopi: beholder = false, spejlet = false } = {}) {
  tjek(m, valgt); if (!beholder) laaste(m, valgt); const v = [...valgt].filter((k) => k[0] !== "o"); if (!v.length) throw new Error("Døre og vinduer følger deres væg. Vælg væggen."); const n = clone(m), ud = new Set(), p2 = (x, y) => P(x, y).map(r0);
  for (const k of v) {
    if (k[0] === "w") { const i = +k.slice(1), w = beholder ? clone(m.walls[i]) : n.walls[i], a = P(w.x1, w.y1).map(r3), b = P(w.x2, w.y2).map(r3), L = geo(m.walls[i]).len; if (beholder) delete w.bid;
      if (spejlet) { [w.x1, w.y1, w.x2, w.y2] = [...b, ...a]; w.openings = (w.openings || []).map((o) => ({ ...o, pos: r3(L - o.pos), ...(o.type === "door" ? { hs: !o.hs } : {}) })).sort((p, q) => p.pos - q.pos); } else [w.x1, w.y1, w.x2, w.y2] = [...a, ...b]; if (beholder) { if (w.openings) for (const o of w.openings) delete o.bid; n.walls.push(w); ud.add("w" + (n.walls.length - 1)); } else ud.add(k); }
    else if (k[0] === "i") { const t0 = n.items.find((q) => "i:" + q.id === k); if (!t0) continue; const t = beholder ? { ...clone(t0), id: uid() } : t0; [t.x, t.y] = p2(t.x, t.y); const g = (((rot(t.rot || 0) % 360) + 360) % 360); t.rot = t.type === "trappe" ? (r0(g / 90) * 90) % 360 : r0(g * 10) / 10; if (beholder) n.items.push(t); ud.add("i:" + t.id); }
    else { const e0 = n.detalje.find((q) => "d:" + q.id === k); if (!e0) continue; const e = beholder ? { ...clone(e0), id: uid() } : e0; if (e.k === "rekt" && Math.abs(P(1000, 0)[0] - P(0, 0)[0]) > 1 && Math.abs(P(1000, 0)[1] - P(0, 0)[1]) > 1) { e.pts = kontur(e)[0].map((q) => [...q]); e.k = "linje"; } e.pts = e.pts.map((q) => p2(...q)); if (e.flader) e.flader = e.flader.map((f) => f.map((q) => p2(...q))); if (beholder) n.detalje.push(e); ud.add("d:" + e.id); }
  }
  // Er alle vægge om et rum med, følger rummets navn med
  const W = v.filter((k) => k[0] === "w").map((k) => m.walls[+k.slice(1)]); if (W.length >= 4) { const X = W.flatMap((w) => [w.x1, w.x2]), Y = W.flatMap((w) => [w.y1, w.y2]), b = [Math.min(...X), Math.max(...X), Math.min(...Y), Math.max(...Y)]; for (const l of [...(n.labels || [])]) if (l.x > b[0] && l.x < b[1] && l.y > b[2] && l.y < b[3]) { const [x, y] = p2(l.x, l.y); if (beholder) n.labels.push({ ...l, x, y }); else { l.x = x; l.y = y; } } }
  if (W.some((w) => w.type !== "int")) delete n.roofParts; return { m: n, valgt: ud };
}
export function drej(m, valgt, c, grader, { kopi: k = false } = {}) { if (!Number.isFinite(grader) || !(grader % 360)) throw new Error("Hvor mange grader skal det drejes?"); const a = (grader * Math.PI) / 180, C = r3(Math.cos(a) * 1e6) / 1e6, S = r3(Math.sin(a) * 1e6) / 1e6; return { ...omform(m, valgt, (x, y) => [c[0] + (x - c[0]) * C - (y - c[1]) * S, c[1] + (x - c[0]) * S + (y - c[1]) * C], (r) => r + grader, { kopi: k }), tekst: `Drejet ${String(grader).replace(".", ",")}°` }; }
/** Spejl i linjen gennem a og b. */
export function spejl(m, valgt, a, b, { kopi: k = true } = {}) {
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l < 1) throw new Error("Spejlet skal gå gennem to forskellige punkter."); const u = [(b[0] - a[0]) / l, (b[1] - a[1]) / l], v = (Math.atan2(u[1], u[0]) * 180) / Math.PI;
  return { ...omform(m, valgt, (x, y) => { const s = (x - a[0]) * u[0] + (y - a[1]) * u[1]; return [2 * (a[0] + u[0] * s) - x, 2 * (a[1] + u[1] * s) - y]; }, (r) => 2 * v + 180 - r, { kopi: k, spejlet: true }), tekst: k ? "Spejlet kopi" : "Spejlet" };
}
/** Stræk som i AutoCAD: alt i fladen P flytter sig, og vægge, der går ud af den, bliver længere eller kortere. */
export function straek(m, P, dx, dy) {
  if (!(P?.length >= 3)) throw new Error("Træk først en ramme om det, der skal strækkes."); dx = r0(dx); dy = r0(dy); if (!dx && !dy) throw new Error("Hvor langt skal der strækkes?"); const inde = (x, y) => iPolygon(P, x, y), n = clone(m), ud = new Set(); let yder = -1;
  m.walls.forEach((w, i) => { if (w.type !== "int") yder++; const a = inde(w.x1, w.y1), b = inde(w.x2, w.y2); if (!a && !b) return; if (m._level && w.type !== "int") return; const g = geo(w), v = n.walls[i], paa = dx * g.ux + dy * g.uy, paaTvaers = Math.abs(dx * g.nx + dy * g.ny); ud.add("w" + i);
    if (a !== b && w.bue) throw new Error("Rammen går midt i en buet væg."); if (a !== b && paaTvaers > 1) throw new Error("Rammen går tværs over en væg, som så ville blive skæv. Lad rammen gå helt rundt om væggen eller helt uden om."); if (a) { v.x1 += dx; v.y1 += dy; } if (b) { v.x2 += dx; v.y2 += dy; } if (a && b) return;
    const L = g.len + (b ? paa : -paa); if (L < 200) throw new Error("Så langt kan der ikke strækkes – en væg ville forsvinde."); const flytO = (ops) => (ops || []).map((o) => { const med = inde(w.x1 + g.ux * o.pos, w.y1 + g.uy * o.pos); return { ...o, pos: r3(o.pos + (a ? (med ? 0 : -paa) : med ? paa : 0)) }; }).sort((p, q) => p.pos - q.pos);
    const ok = (ops) => ops.every((o, k) => o.pos - o.width / 2 > 20 && o.pos + o.width / 2 < L - 20 && (!k || o.pos - ops[k - 1].pos >= (o.width + ops[k - 1].width) / 2)); v.openings = flytO(w.openings); if (!ok(v.openings)) throw new Error("En dør eller et vindue er i vejen.");
    if (w.type !== "int") for (const lv of Object.values(n.levels || {})) if (lv?.ext?.[yder]) { lv.ext[yder] = flytO(lv.ext[yder]); if (!ok(lv.ext[yder])) throw new Error("Et vindue på en anden etage er i vejen."); } });
  for (const t of n.items || []) if (inde(t.x, t.y)) { t.x += dx; t.y += dy; ud.add("i:" + t.id); } for (const l of n.labels || []) if (inde(l.x, l.y)) { l.x += dx; l.y += dy; }
  for (const e of n.detalje || []) { if (laast(m, e.id)) continue; let r = false; const f = (p) => (inde(...p) ? ((r = true), [r0(p[0] + dx), r0(p[1] + dy)]) : p); e.pts = e.pts.map(f); if (e.flader) e.flader = e.flader.map((q) => q.map(f)); if (r) ud.add("d:" + e.id); }
  if (!ud.size) throw new Error("Der er ingen vægender eller møbler i rammen."); delete n.roofParts; return { m: n, valgt: ud, tekst: `Strakt ${m2(dx, dy)}` };
}
/** Parallelle vægge i afstanden d. side: 1, -1 eller 0 (begge). */
export function parallel(m, valgt, d, side = 1) { tjek(m, valgt); const W = [...valgt].filter((k) => k[0] === "w").map((k) => +k.slice(1)).filter((i) => !m.walls[i].bue); if (!W.length) throw new Error("Vælg en lige væg."); if (!(Math.abs(d) >= 50)) throw new Error("Afstanden skal være mindst 5 cm."); let n = m; const ud = new Set(); for (const i of W) for (const s of side ? [side] : [1, -1]) { n = offsetWall(n, i, d * s); const w = n.walls[n.walls.length - 1]; delete w.bid; ud.add("w" + (n.walls.length - 1)); } return { m: n, valgt: ud, tekst: `${ud.size > 1 ? `${ud.size} parallelle vægge` : "Parallel væg"}, ${r0(Math.abs(d) / 10)} cm væk` }; }
/** Gør de valgte som kilden (som Match egenskaber): vægtype og tykkelse, dørens eller vinduets mål og type, møblets mål. */
export function ens(m, kilde, valgt) {
  tjek(m, valgt); const S = [...valgt].filter((k) => k[0] === kilde[0] && k !== kilde); if (!S.length) throw new Error("Tryk på en ting af samme slags som det valgte."); const n = clone(m), O = (k) => { const [i, j] = k.slice(1).split(":").map(Number); return [m.walls[i], n.walls[i], j]; }, tag = (fra, til, K) => { for (const f of K) if (fra[f] === undefined) delete til[f]; else til[f] = clone(fra[f]); }; let antal = 0;
  if (kilde[0] === "w") { const f = m.walls[+kilde.slice(1)]; for (const k of S) { const t = n.walls[+k.slice(1)]; if ((t.type === "int") !== (f.type === "int")) continue; tag(f, t, ["thickness", "vt", "vende", "h", "baerende"]); antal++; } if (!antal) throw new Error("Yder- og indervægge kan ikke gøres ens."); }
  else if (kilde[0] === "o") { const [w, , j] = O(kilde), f = w.openings[j]; for (const k of S) { const [w0, t, q] = O(k), o = t.openings[q]; if (o.type !== f.type) continue; tag(f, o, ["width", "height", "sill", "style", "slag"]); const L = geo(w0).len; if (o.pos - o.width / 2 < 40 || o.pos + o.width / 2 > L - 40 || t.openings.some((z, y) => y !== q && Math.abs(z.pos - o.pos) < (z.width + o.width) / 2 + 40)) throw new Error("Der er ikke plads til det mål alle steder."); antal++; } if (!antal) throw new Error("En dør og et vindue kan ikke gøres ens."); }
  else if (kilde[0] === "i") { const f = m.items.find((t) => "i:" + t.id === kilde); for (const k of S) { const t = n.items.find((q) => "i:" + q.id === k); if (t.type !== f.type) continue; tag(f, t, ["w", "d", "h", "z", "p", "farve"]); antal++; } if (!antal) throw new Error("Vælg møbler af samme slags."); }
  else { const f = m.detalje.find((e) => "d:" + e.id === kilde); laaste(m, S); for (const k of S) { tag(f, n.detalje.find((q) => "d:" + q.id === k), ["farve", "stil", "tyk", "lag"]); antal++; } }
  return { m: n, valgt: new Set(valgt), tekst: `${antal} gjort ens` };
}
