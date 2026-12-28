// Det, en kommune ser efter på tegningerne til en byggeansøgning, regnet ud af modellen: højder over terræn, det skrå højdegrænseplan punkt for punkt,
// arealer før og efter, redningsåbninger, dagslys og adgang. Reglerne er bygningsreglementets hovedregler for enfamiliehuse (BR18); en lokalplan kan
// sige andet. Rene funktioner – arkene sættes sammen i tegningssaet.js.
import { bounds, facade, floorsOf, stacked, wallGeom, DECK } from "./cad.js";
import { outerBox, outerCorners } from "./cad-plan.js";
import { outwardSign, roofThickness } from "./cad-build.js";
import { REM, roofOH, tagTop } from "./roof3d.js";
import { designOf, DOORS, windowPanes, WINDOWS } from "./design.js";
import { antalPlaner, levelName, levelView } from "./levels.js";
import { tagRedning } from "./loft.js";
import { byggeret, facadeTerraen, kantTyper, koteTekst, TERRAEN, terraen } from "./terraen.js";
import { iBrug, tagdele, tagetage } from "./tagetage.js";
import { iPoly, iRum, omrids, polyAreal, rumAf } from "./inst-grund.js";

export { TERRAEN };
export const REGLER = { skraa: 1.4, hoejde: 8.5, redning: { b: 500, h: 600, sum: 1500, bryst: 1200 }, dagslys: 10, rumhoejde: 2300, doer: 770, skel: 2500 };
const r1 = (v) => Math.round(v * 10) / 10, segAfst = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2)); return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy); };

/** Er noget af bygningen eksisterende, og er noget nyt? */
export function nytOgGammelt(m) { const ny = (m.walls || []).some((w) => w.phase === "ny") || !!m.annex, gl = !!m.meta?.eksisterende || ny; return { ny: ny || !gl, eksisterende: gl, blandet: ny && gl }; }

/**
 * Bygningens højder i mm over terræn, og om alt holder sig under det skrå højdegrænseplan (1,4 × afstanden til skel).
 * Hvert punkt på taget – også udhænget – måles lodret fra terrænet under det og holdes op mod afstanden til det nærmeste skel mod nabo eller sti
 * (BR18 § 177: reglen gælder ikke mod vej). margin = mm til grænsen det værste sted (negativ = for højt). streng = det samme, hvis et skel,
 * Jarvis kun gætter på er vej, i stedet er naboskel.
 */
export function hoejdeTjek(m0) {
  const m = stacked(m0), T = tagTop(m), b = outerBox(m), g = m0.site?.grundPts?.length > 2 ? m0.site.grundPts : null, H = m.wallHeight || 2600, OH = roofOH(m), TR = terraen(m0), kant = g ? kantTyper(m0) : [];
  let maks = 0; for (const s of ["south", "east"]) { try { maks = Math.max(maks, facade(m, s).top); } catch { /* skrå vægge */ } }
  const flad = !m.roof?.type || m.roof.type === "flat", facadeH = H + (m.build ? REM + roofThickness(m).v : 0) - TR.min;
  const ud = { maks: maks - TERRAEN, facade: 0, flad, margin: null, streng: null, punkt: null, terraen: TR }; if (!maks) { ud.facade = Math.min(facadeH, ud.maks); return ud; }
  const akse = (lo, hi, ekstra) => [...new Set([...Array.from({ length: Math.ceil((hi - lo) / 250) + 1 }, (_, i) => Math.min(hi, lo + i * 250)), ...ekstra.filter((v) => v >= lo && v <= hi)])];
  const X = akse(b.minX - OH, b.maxX + OH, T?.xs || []), Y = akse(b.minY - OH, b.maxY + OH, T?.ys || []), afst = (p, med) => { if (!iPoly(g, p)) return 0; let d = Infinity; g.forEach((a, i) => { if (med(kant[i])) d = Math.min(d, segAfst(p, a, g[(i + 1) % g.length])); }); return d; };
  let hoej = -Infinity; const tjek = (p, z) => { const h = z - TR.z(...p); hoej = Math.max(hoej, h); if (!g) return; const d = afst(p, (k) => k.type !== "vej"), mg = d * REGLER.skraa - h, ds = afst(p, (k) => k.type !== "vej" || !k.valgt); if (Number.isFinite(mg) && (ud.margin == null || mg < ud.margin)) { ud.margin = mg; ud.punkt = { x: p[0], y: p[1], h, d, graense: d * REGLER.skraa }; } if (Number.isFinite(ds)) ud.streng = Math.min(ud.streng ?? Infinity, ds * REGLER.skraa - h); };
  if (T) for (const x of X) for (const y of Y) { const z = T.z(x, y); if (z != null) tjek([x, y], z); } else for (const c of outerCorners(m)) tjek(c, maks);
  if (T && m0.levels?.tag) for (const d of tagdele(m0)) if (d.type === "kvist" && !d.fejl) { for (const c of [[d.x0, d.y0], [d.x1, d.y0], [d.x1, d.y1], [d.x0, d.y1]]) tjek(c, d.top); }   // kvistens tag regnes med
  if (TR.maalt && hoej > 0) ud.maks = hoej; ud.facade = Math.min(facadeH, ud.maks); return ud;
}
/** Vandret afstand fra huset til skel til venstre og højre på en facade (mm, null = ukendt), og hvad der er på den anden side (nabo, vej eller sti). */
export function skelVedFacade(m, side) {
  const g = m.site?.grundPts; if (!(g?.length > 2)) return { venstre: null, hoejre: null, vType: null, hType: null };
  const vand = side === "south" || side === "north", straale = (p, ret) => { let best = null; for (let i = 0; i < g.length; i++) { const a = g[i], c = g[(i + 1) % g.length], q = vand ? 1 : 0, k = vand ? 0 : 1, da = a[q] - p[q], dc = c[q] - p[q]; if (da * dc > 0 || Math.abs(da - dc) < 1e-6) continue; const v = a[k] + ((c[k] - a[k]) * da) / (da - dc), d = (v - p[k]) * ret; if (d >= -1 && (best == null || d < best.d)) best = { d: Math.max(0, d), i }; } return best; };
  const C = outerCorners(m), mindst = (ret) => { const D = C.map((p) => straale(p, ret)).filter(Boolean).sort((p, q) => p.d - q.d); return D[0] || null; }, minus = mindst(-1), plus = mindst(1), K = kantTyper(m), par = (v, h) => ({ venstre: v ? v.d : null, hoejre: h ? h.d : null, vType: v ? K[v.i].type : null, hType: h ? K[h.i].type : null });
  return side === "south" || side === "east" ? par(minus, plus) : par(plus, minus);
}

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]), mt = (mm, d = 2) => (mm / 1000).toFixed(d).replace(".", ",");
/** Husets silhuet fra en side med terræn, skel på begge sider, det skrå højdegrænseplan og 8,5 m-grænsen. mm i virkeligheden; mst = arkets målestok. */
export function hoejdeprofilSVG(m0, side, { mst = 200, titel = "" } = {}) {
  const m = stacked(m0), f = facade(m, side), OB = outerBox(m0), W = side === "south" || side === "north" ? OB.w : OB.d, t = (W - f.width) / 2, S = skelVedFacade(m0, side), fs = 2.5 * mst, sw = 0.18 * mst, P = [], H = hoejdeTjek(m0), B = byggeret(m0), [zv, zh] = facadeTerraen(m0, side, OB), zt = (u) => zv + (zh - zv) * Math.max(-0.5, Math.min(1.5, u / W)), Z = Math.min(zv, zh);
  const spejl = side === "north" || side === "west", O0 = f.outline.map(([u, z]) => [spejl ? f.width - u + t : u + t, z]), O = O0.map(([u, z]) => [u <= t + 1 ? 0 : u >= W - t - 1 ? W : u, z]);
  const L = S.venstre ?? 3000, R = S.hoejre ?? 3000, x0 = -Math.min(L, 14000), x1 = W + Math.min(R, 14000), max = B.hoejde * 1000 + Math.max(zv, zh), top = Math.max(f.top, max) + fs * 3;
  const l = (a, b, c, w = 1, d = "") => `<line x1="${a[0].toFixed(0)}" y1="${(-a[1]).toFixed(0)}" x2="${b[0].toFixed(0)}" y2="${(-b[1]).toFixed(0)}" stroke="${c}" stroke-width="${(sw * w).toFixed(1)}"${d ? ` stroke-dasharray="${d}"` : ""}/>`, tx = (x, z, s, { a = "middle", c = "#1b1d21", b = 0, r = 0, f: q = fs } = {}) => `<text x="${x.toFixed(0)}" y="${(-z).toFixed(0)}" font-size="${q.toFixed(0)}" text-anchor="${a}" fill="${c}"${b ? ' font-weight="700"' : ""}${r ? ` transform="rotate(${r} ${x.toFixed(0)} ${(-z).toFixed(0)})"` : ""}>${esc(s)}</text>`;
  const pl = (L) => L.map((p) => `${p[0].toFixed(0)},${(-p[1]).toFixed(0)}`).join(" "), knaek = [x0 - fs * 3, -W / 2, 0, W, W * 1.5, x1 + fs * 3].filter((u) => u >= x0 - fs * 3 && u <= x1 + fs * 3), bund = Math.min(...knaek.map(zt)) - fs, jord = knaek.map((u) => [u, zt(u)]);
  // Tilladt område: under det skrå plan mod nabo og sti (ikke mod vej) og under den største højde, målt fra terrænet
  const v0 = -L, h0 = W + R, skraaV = S.venstre != null && S.vType !== "vej", skraaH = S.hoejre != null && S.hType !== "vej", loft = (u) => zt(u) + Math.min(B.hoejde * 1000, skraaV ? Math.max(0, u - v0) * REGLER.skraa : 1e9, skraaH ? Math.max(0, h0 - u) * REGLER.skraa : 1e9), op = (B.hoejde * 1000) / REGLER.skraa;
  const us = [...new Set([x0, x1, 0, W, -W / 2, W * 1.5, v0 + op, h0 - op, (v0 + h0) / 2])].filter((u) => u >= x0 && u <= x1).sort((a, b) => a - b), G = us.map((u) => [u, loft(u)]);
  P.push(`<polygon points="${pl([[x0, zt(x0)], ...G, [x1, zt(x1)], ...jord.filter((p) => p[0] > x0 && p[0] < x1).reverse()])}" fill="#eaf5ec" stroke="none"/>`); for (let i = 1; i < G.length; i++) P.push(l(G[i - 1], G[i], "#1a7f37", 2, `${sw * 14} ${sw * 5} ${sw * 2} ${sw * 5}`));
  // Huset: krop og udhæng
  P.push(`<polygon points="${pl([[0, zv], ...O.map(([u, z]) => [u, Math.max(z, 0)]), [W, zh]])}" fill="#dfe2e5" stroke="#1b1d21" stroke-width="${(sw * 2).toFixed(1)}"/>`, `<polygon points="${pl([...jord, [jord.at(-1)[0], bund], [jord[0][0], bund]])}" fill="#e9e3d4"/>`); for (let i = 1; i < jord.length; i++) P.push(l(jord[i - 1], jord[i], "#5b4b33", 2.4));
  for (const [x, d, s, art] of [[-L, S.venstre, -1, S.vType], [W + R, S.hoejre, 1, S.hType]]) { if (d == null) continue; const kant = s < 0 ? 0 : W, inde = d <= 14000, xs = inde ? x : s < 0 ? x0 : x1; if (inde) P.push(l([x, zt(x) - fs * 0.8], [x, zt(x) + fs * 5], "#c0392b", 2, `${sw * 10} ${sw * 4}`), tx(x, zt(x) + fs * 5.5, { vej: "VEJSKEL", sti: "SKEL MOD STI" }[art] || "NABOSKEL", { c: "#a93226", b: 1 })); const y = Z - fs * 2.6; P.push(l([kant, y], [xs, y], "#1f5fa8", 1), ...[kant, xs].map((v) => l([v - fs * 0.35, y - fs * 0.35], [v + fs * 0.35, y + fs * 0.35], "#1f5fa8", 2)), tx((kant + xs) / 2, y + fs * 0.4, `${mt(d)} m${inde ? "" : " →"}`, { c: "#1f5fa8" })); }
  P.push(l([0, Z - fs * 2.6], [W, Z - fs * 2.6], "#333", 1), ...[0, W].map((v) => l([v - fs * 0.35, Z - fs * 2.95], [v + fs * 0.35, Z - fs * 2.25], "#333", 2)), tx(W / 2, Z - fs * 2.2, `${mt(W)} m`));
  // Højder over terræn
  const xk = W * 0.5; if (H.terraen.maalt) P.push(tx(xk, (Z + f.top) / 2, `Totalhøjde ${mt(H.maks)} m`, { c: "#b3261e", b: 1 }), tx(xk, (Z + f.top) / 2 - fs * 1.4, "målt fra terrænet under taget", { c: "#333" }));   // terrænet falder også ind i billedet, så et mål fra jordlinjen ville være misvisende
  else P.push(l([xk, Z], [xk, f.top], "#b3261e", 1.2), ...[Z, f.top].map((z) => l([xk - fs * 0.35, z - fs * 0.35], [xk + fs * 0.35, z + fs * 0.35], "#b3261e", 2)), tx(xk + fs * 0.5, (Z + f.top) / 2, `Total ${mt(f.top - Z)} m`, { a: "start", c: "#b3261e", b: 1 }), tx(xk + fs * 0.5, (Z + f.top) / 2 - fs * 1.4, `Facade ${mt(H.facade)} m`, { a: "start", c: "#333" }));
  if (H.terraen.maalt) P.push(...[[0, zv, "end", -1], [W, zh, "start", 1]].map(([u, z, a, q]) => tx(u + q * fs * 0.6, z + fs * 0.5, `Terræn ${koteTekst(m0, z)}`, { a, c: "#5b4b33", b: 1 })));
  P.push(tx((Math.max(x0, v0 + op) + Math.min(x1, h0 - op)) / 2 || W / 2, max + fs * 0.5, `Højst ${String(B.hoejde).replace(".", ",")} m over terræn`, { c: "#1a7f37" })); if (skraaV || skraaH) P.push(tx(x0, top - fs * 0.8, "Skråt højdegrænseplan: 1,4 × afstand til naboskel og sti", { a: "start", c: "#1a7f37" }));
  const a0 = x0 - fs * 4, b0 = Math.max(x1 + fs * 4, x0 + fs * 26), y0 = Math.min(Z - fs * 4.2, bund - fs * 0.2); return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${a0.toFixed(0)} ${(-top - fs * 0.6).toFixed(0)} ${(b0 - a0).toFixed(0)} ${(top + fs * 0.6 - y0).toFixed(0)}" font-family="Helvetica,Arial,sans-serif" role="img" aria-label="${esc(titel || "Højder og skel")}">${P.join("")}</svg>`;
}

/** Arealer pr. etage før og efter byggeriet (m², brutto inkl. ydervægge) og grundens tal. */
export function arealer(m) {
  const n = floorsOf(m), F = nytOgGammelt(m), A = (q) => { try { return r1(polyAreal(omrids(q)) / 1e6); } catch { return null; } }, foerM = F.blandet ? { ...m, annex: undefined, walls: m.walls.filter((w) => w.phase !== "ny") } : m, R = [];
  for (let k = 0; k < n; k++) { const efter = A(k ? levelView(m, k) : m), foer = !F.eksisterende ? 0 : F.blandet ? A(k ? levelView(foerM, k) : foerM) : efter; R.push({ navn: n > 1 ? (k ? levelName(k) : "Stueplan") : "Bolig", foer, efter, nyt: efter != null && foer != null ? r1(efter - foer) : null }); }
  if (iBrug(m)) { const a = tagetage(m)?.areal || 0, gl = m.roof.tagetage === "findes" && F.eksisterende ? a : 0; R.push({ navn: "Tagetage (1,5 m-reglen)", foer: gl, efter: a, nyt: r1(a - gl) }); }
  const ud = r1((m.site?.udhuse || []).reduce((s, u) => s + (u.areal || (u.pts ? polyAreal(u.pts) / 1e6 : 0)), 0)), sum = (k) => r1(R.reduce((s, r) => s + (r[k] || 0), 0)); return { raekker: R, udhuse: ud, foer: sum("foer"), nyt: sum("nyt"), efter: sum("efter") };
}

/** Det frie lysningsmål på et vindues største oplukkelige ramme (skøn: rammen tager 60 mm i hver side). */
export function redningsmaal(m, o) {
  const st = o.style || designOf(m).window.style, ws = WINDOWS[st] || WINDOWS.fag2; if (!ws.opening) return null;
  const p = windowPanes(st, 0, 0, o.width, o.height, 70, 50).sort((a, b) => b.w * b.h - a.w * a.h)[0]; if (!p) return null; const b = Math.round(p.w), h = Math.round(p.h), R = REGLER.redning; return { b, h, ok: b >= R.b && h >= R.h && b + h >= R.sum && (o.sill || 0) <= R.bryst };
}
/** Hvert rum på en etage: areal, glas, dagslys, redningsåbning og døre. ophold = rum, hvor man opholder sig eller sover. */
export function rumTjek(m, k = 0) {
  const mv = k ? levelView(m, k) : m, D = designOf(m), rum = rumAf(mv).filter((r) => r.kind !== "ude").map((r) => ({ navn: r.name, areal: r1(r.areal), kind: r.kind, x: r.lx ?? r.cx, y: r.ly ?? r.cy, r, glas: 0, vinduer: [], udgang: false, ophold: ["stue", "alrum", "koekken", "sove", "vaer"].includes(r.kind) || /tilbyg|udestue/i.test(r.name || "") }));
  const ud = []; for (const [wi, w] of (mv.walls || []).entries()) { if (w.type === "int") continue; let g; try { g = wallGeom(w); } catch { continue; } const s = -outwardSign(w, mv), t = (w.thickness || 300) / 2 + 250;
    for (const [oi, o] of (w.openings || []).entries()) { const x = w.x1 + g.ux * o.pos, y = w.y1 + g.uy * o.pos, q = [x + g.nx * s * t, y + g.ny * s * t], r = rum.find((z) => iRum(z.r, q[0], q[1], 60)); const dor = o.type === "door", ds = DOORS[o.style || D.door], glas = dor ? (ds?.glass || 0) * Math.max(0, (o.width - 300) * (o.height - 250)) : windowPanes(o.style || D.window.style, 0, 0, o.width, o.height, 70, 50).reduce((a, p) => a + p.w * p.h, 0), red = dor ? { ok: o.width >= 700 } : redningsmaal(m, o);
      const ude = [x - g.nx * s * t, y - g.ny * s * t], nabo = rum.find((z) => z !== r && iRum(z.r, ude[0], ude[1], 60));   // åbning mellem hus og tilbygning: den fører ikke ud i det fri
      if (nabo) { if (r) r.nabo = nabo; if (dor && (o.open || o.width >= 1100)) { if (r) r.aabentTil = nabo; nabo.aabentTil = r; } continue; }
      const e = { wi, oi, x, y, nx: -g.nx * s, ny: -g.ny * s, dor, fri: dor ? o.width - 100 : 0, red: !!red?.ok, o }; ud.push(e); if (r) { r.glas += glas / 1e6; r.vinduer.push(e); if (dor) r.udgang = true; } } }
  if (mv._loft) for (const d of tagdele(mv)) { const R = tagRedning(d), x = (d.x0 + d.x1) / 2, y = (d.y0 + d.y1) / 2, r = rum.find((z) => iRum(z.r, x - d.dir[0] * (d.type === "kvist" ? 300 : 0), y - d.dir[1] * (d.type === "kvist" ? 300 : 0), 60)) || rum.find((z) => iRum(z.r, x, y, 400)); if (d.fejl) continue; const e = { x, y, nx: d.dir[0], ny: d.dir[1], dor: false, fri: 0, red: R.ok, tag: d.type, o: d }; ud.push(e); if (r) { r.glas += R.glas || 0; r.vinduer.push(e); } }   // tagvinduer og kviste
  for (const r of rum) { r.glas = Math.round(r.glas * 100) / 100; r.pct = r.areal ? r1((r.glas / r.areal) * 100) : 0; r.redning = r.vinduer.some((v) => v.red); r.aabent = false; }
  for (const r of rum) { if (r.aabentTil && !r.vinduer.length && r.aabentTil.vinduer.length) r.aabent = r.aabentTil.navn; delete r.nabo; delete r.aabentTil; }
  // Et køkken uden egne vinduer, der er åbent mod stuen, regnes sammen med det rum
  for (const w of mv.walls || []) if (w.type === "int") for (const o of w.openings || []) if (o.open || o.width >= 1100) { let g; try { g = wallGeom(w); } catch { continue; } const c = [w.x1 + g.ux * o.pos, w.y1 + g.uy * o.pos], [a, b] = [1, -1].map((z) => rum.find((r) => iRum(r.r, c[0] + g.nx * z * 300, c[1] + g.ny * z * 300, 60))); if (a && b && a !== b) for (const [p, q] of [[a, b], [b, a]]) if (p.ophold && !p.vinduer.length && q.vinduer.length) p.aabent = q.navn; }
  return { rum, aabninger: ud, model: mv };
}
/** Punkterne til tjeklisten: [{ id, gruppe, level, title, text }] – brand, dagslys, adgang og højde. */
export function myndighedsTjek(m) {
  const U = [], add = (id, gruppe, level, title, text) => U.push({ id, gruppe, level, title, text }), n = floorsOf(m), H = hoejdeTjek(m), navne = (L) => L.map((r) => r.navn).join(", ");
  if (H.margin != null) add("skraa", "Byggeret", H.margin < 0 ? "bad" : H.streng < 0 ? "warn" : "ok", "Skråt højdegrænseplan", H.margin >= 0 && H.streng < 0 ? `Overholdt, hvis skellet ved adressen er mod vej. Er det mod en nabo, er taget ${mt(-H.streng)} m for højt. Vælg, hvad der er på den anden side, under Skel, terræn, tagetage og lokalplan.` : H.margin >= 0 ? `Hele taget er kontrolleret punkt for punkt. Tættest på grænsen er der ${mt(H.margin)} m at give af.` : `Taget er ${mt(-H.margin)} m for højt ${mt(H.punkt.d)} m fra naboskel eller sti, hvor det højst må være ${mt(H.punkt.graense)} m. Flyt huset, sænk taget, eller søg om en helhedsvurdering.`);
  const alle = Array.from({ length: m.levels?.tag?.walls?.length ? antalPlaner(m) : n }, (_, k) => rumTjek(m, k)), R = alle.flatMap((t) => t.rum), uden = R.filter((r) => r.ophold && r.kind !== "koekken" && !r.redning && !r.aabent), mork = R.filter((r) => r.ophold && r.pct < REGLER.dagslys && !r.aabent);
  add("redning", "Brand, lys og adgang", uden.length ? "bad" : "ok", "Redningsåbninger", uden.length ? `${navne(uden)} mangler en redningsåbning til det fri. Den skal være mindst 0,5 m bred og 0,6 m høj, tilsammen 1,5 m, og højst 1,2 m over gulvet.` : "Alle opholds- og soverum har en redningsåbning eller en dør til det fri.");
  add("dagslys", "Brand, lys og adgang", mork.length ? "warn" : "ok", "Dagslys", mork.length ? `${mork.map((r) => `${r.navn} (${String(r.pct).replace(".", ",")} %)`).join(", ")} har mindre glas end 10 % af gulvet. Sæt større vinduer i, eller dokumentér dagslyset med en beregning.` : "Glasarealet er mindst 10 % af gulvet i alle opholdsrum.");
  const rh = m.wallHeight || 2600; add("rumhoejde", "Brand, lys og adgang", rh >= REGLER.rumhoejde ? "ok" : "warn", "Rumhøjde", `${mt(rh)} m. Vejledende mindst 2,30 m i opholdsrum.`);
  const D = alle[0].aabninger.filter((a) => a.dor), bred = D.filter((a) => a.fri >= REGLER.doer); if (D.length) add("adgang", "Brand, lys og adgang", bred.length ? "info" : "warn", "Adgang uden trin", `${bred.length ? `Indgangsdøren har mindst 0,77 m fri bredde.` : "Ingen yderdør har 0,77 m fri bredde. Vælg en bredere hoveddør."} Ved nybyggeri skal der være niveaufri adgang: terrænet hæves ved døren, eller der laves en rampe (${H.terraen.maalt ? `terrænet ligger mellem ${koteTekst(m, H.terraen.min)} og ${koteTekst(m, H.terraen.maks)} ved huset` : "terræn er her 0,15 m under gulv"}).`);
  if (H.terraen.maalt && H.terraen.maks > -100) add("fugt", "Brand, lys og adgang", "warn", "Terræn tæt på gulvet", `Det højeste terræn ligger ${H.terraen.maks > 0 ? `${mt(H.terraen.maks)} m over` : `kun ${mt(-H.terraen.maks)} m under`} gulvet i stuen. Det kræver afgravning, støttemur eller fugtsikring af ydervæggen.`);
  if (H.terraen.forskel >= 500) add("niveau", "Byggeret", "info", "Skrånende grund", `Terrænet falder ${mt(H.terraen.forskel)} m langs huset. Højderne er målt lodret fra terrænet under hvert punkt. Kommunen kan fastsætte et niveauplan at måle fra (BR18 § 456), så spørg om det, før du søger.`);
  return U;
}
