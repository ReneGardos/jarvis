// Det, en kommune ser efter på tegningerne til en byggeansøgning, regnet ud af modellen: højder over terræn, det skrå højdegrænseplan punkt for punkt,
// arealer før og efter, redningsåbninger, dagslys og adgang. Reglerne er bygningsreglementets hovedregler for enfamiliehuse (BR18); en lokalplan kan
// sige andet. Rene funktioner – arkene sættes sammen i tegningssaet.js.
import { bounds, facade, floorsOf, stacked, wallGeom, DECK } from "./cad.js";
import { outerBox, outerCorners } from "./cad-plan.js";
import { outwardSign, roofThickness } from "./cad-build.js";
import { REM, roofOH, tagTop } from "./roof3d.js";
import { designOf, DOORS, windowPanes, WINDOWS } from "./design.js";
import { levelName, levelView } from "./levels.js";
import { iPoly, iRum, omrids, polyAreal, rumAf } from "./inst-grund.js";

export const TERRAEN = -150;                                     // terræn ved huset, mm under gulv i stueplan
export const REGLER = { skraa: 1.4, hoejde: 8.5, redning: { b: 500, h: 600, sum: 1500, bryst: 1200 }, dagslys: 10, rumhoejde: 2300, doer: 770, skel: 2500 };
const r1 = (v) => Math.round(v * 10) / 10, segAfst = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2)); return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy); };

/** Er noget af bygningen eksisterende, og er noget nyt? */
export function nytOgGammelt(m) { const ny = (m.walls || []).some((w) => w.phase === "ny") || !!m.annex, gl = !!m.meta?.eksisterende || ny; return { ny: ny || !gl, eksisterende: gl, blandet: ny && gl }; }

/**
 * Bygningens højder i mm over terræn, og om alt holder sig under det skrå højdegrænseplan (1,4 × afstanden til skel).
 * Hvert punkt på taget – også udhænget – holdes op mod afstanden til det nærmeste skel. margin = mm til grænsen det værste sted (negativ = for højt).
 */
export function hoejdeTjek(m0) {
  const m = stacked(m0), T = tagTop(m), b = outerBox(m), g = m0.site?.grundPts?.length > 2 ? m0.site.grundPts : null, H = m.wallHeight || 2600, OH = roofOH(m);
  let maks = 0; for (const s of ["south", "east"]) { try { maks = Math.max(maks, facade(m, s).top); } catch { /* skrå vægge */ } }
  const flad = !m.roof?.type || m.roof.type === "flat", facadeH = H + (m.build ? REM + roofThickness(m).v : 0) - TERRAEN;
  const ud = { maks: maks - TERRAEN, facade: Math.min(facadeH, maks - TERRAEN), flad, margin: null, punkt: null }; if (!g || !maks) return ud;
  const akse = (lo, hi, ekstra) => [...new Set([...Array.from({ length: Math.ceil((hi - lo) / 250) + 1 }, (_, i) => Math.min(hi, lo + i * 250)), ...ekstra.filter((v) => v >= lo && v <= hi)])];
  const X = akse(b.minX - OH, b.maxX + OH, T?.xs || []), Y = akse(b.minY - OH, b.maxY + OH, T?.ys || []), tjek = (p, z) => { const h = z - TERRAEN, d = iPoly(g, p) ? Math.min(...g.map((a, i) => segAfst(p, a, g[(i + 1) % g.length]))) : 0, mg = d * REGLER.skraa - h; if (ud.margin == null || mg < ud.margin) { ud.margin = mg; ud.punkt = { x: p[0], y: p[1], h, d, graense: d * REGLER.skraa }; } };
  if (T) for (const x of X) for (const y of Y) { const z = T.z(x, y); if (z != null) tjek([x, y], z); } else for (const c of outerCorners(m)) tjek(c, maks);
  return ud;
}
/** Vandret afstand fra huset til skel til venstre og højre på en facade (mm, null = ukendt). */
export function skelVedFacade(m, side) {
  const g = m.site?.grundPts; if (!(g?.length > 2)) return { venstre: null, hoejre: null };
  const vand = side === "south" || side === "north", straale = (p, ret) => { let best = null; for (let i = 0; i < g.length; i++) { const a = g[i], c = g[(i + 1) % g.length], q = vand ? 1 : 0, k = vand ? 0 : 1, da = a[q] - p[q], dc = c[q] - p[q]; if (da * dc > 0 || Math.abs(da - dc) < 1e-6) continue; const v = a[k] + ((c[k] - a[k]) * da) / (da - dc), d = (v - p[k]) * ret; if (d >= -1 && (best == null || d < best)) best = Math.max(0, d); } return best; };
  const C = outerCorners(m), mindst = (ret) => { const D = C.map((p) => straale(p, ret)).filter((v) => v != null); return D.length ? Math.min(...D) : null; }, minus = mindst(-1), plus = mindst(1);
  return side === "south" || side === "east" ? { venstre: minus, hoejre: plus } : { venstre: plus, hoejre: minus };
}

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]), mt = (mm, d = 2) => (mm / 1000).toFixed(d).replace(".", ",");
/** Husets silhuet fra en side med terræn, skel på begge sider, det skrå højdegrænseplan og 8,5 m-grænsen. mm i virkeligheden; mst = arkets målestok. */
export function hoejdeprofilSVG(m0, side, { mst = 200, titel = "" } = {}) {
  const m = stacked(m0), f = facade(m, side), OB = outerBox(m0), W = side === "south" || side === "north" ? OB.w : OB.d, t = (W - f.width) / 2, S = skelVedFacade(m0, side), fs = 2.5 * mst, sw = 0.18 * mst, P = [], H = hoejdeTjek(m0), Z = TERRAEN;
  const spejl = side === "north" || side === "west", O0 = f.outline.map(([u, z]) => [spejl ? f.width - u + t : u + t, z]), O = O0.map(([u, z]) => [u <= t + 1 ? 0 : u >= W - t - 1 ? W : u, z]);
  const L = S.venstre ?? 3000, R = S.hoejre ?? 3000, x0 = -Math.min(L, 14000), x1 = W + Math.min(R, 14000), max = REGLER.hoejde * 1000 + Z, top = Math.max(f.top, max) + fs * 3;
  const l = (a, b, c, w = 1, d = "") => `<line x1="${a[0].toFixed(0)}" y1="${(-a[1]).toFixed(0)}" x2="${b[0].toFixed(0)}" y2="${(-b[1]).toFixed(0)}" stroke="${c}" stroke-width="${(sw * w).toFixed(1)}"${d ? ` stroke-dasharray="${d}"` : ""}/>`, tx = (x, z, s, { a = "middle", c = "#1b1d21", b = 0, r = 0, f: q = fs } = {}) => `<text x="${x.toFixed(0)}" y="${(-z).toFixed(0)}" font-size="${q.toFixed(0)}" text-anchor="${a}" fill="${c}"${b ? ' font-weight="700"' : ""}${r ? ` transform="rotate(${r} ${x.toFixed(0)} ${(-z).toFixed(0)})"` : ""}>${esc(s)}</text>`;
  P.push(`<rect x="${(x0 - fs * 3).toFixed(0)}" y="${-Z}" width="${(x1 - x0 + fs * 6).toFixed(0)}" height="${(fs * 1).toFixed(0)}" fill="#e9e3d4"/>`, l([x0 - fs * 3, Z], [x1 + fs * 3, Z], "#5b4b33", 2.4));
  // Tilladt område under grænserne
  const v0 = -L, h0 = W + R, op = (REGLER.hoejde * 1000) / REGLER.skraa, G = []; if (S.venstre != null) G.push([Math.max(x0, v0), Z + (Math.max(x0, v0) - v0) * REGLER.skraa], [Math.min(v0 + op, (v0 + h0) / 2), Math.min(max, Z + ((h0 - v0) / 2) * REGLER.skraa)]); else G.push([x0, max]); if (S.hoejre != null) G.push([Math.max(h0 - op, (v0 + h0) / 2), Math.min(max, Z + ((h0 - v0) / 2) * REGLER.skraa)], [Math.min(x1, h0), Z + (h0 - Math.min(x1, h0)) * REGLER.skraa]); else G.push([x1, max]);
  P.push(`<polygon points="${[[x0, Z], ...G, [x1, Z]].map((p) => `${p[0].toFixed(0)},${(-p[1]).toFixed(0)}`).join(" ")}" fill="#eaf5ec" stroke="none"/>`); for (let i = 1; i < G.length; i++) P.push(l(G[i - 1], G[i], "#1a7f37", 2, `${sw * 14} ${sw * 5} ${sw * 2} ${sw * 5}`));
  // Huset: krop og udhæng
  P.push(`<polygon points="${[[0, Z], ...O.map(([u, z]) => [u, Math.max(z, 0)]), [W, Z]].map((p) => `${p[0].toFixed(0)},${(-p[1]).toFixed(0)}`).join(" ")}" fill="#dfe2e5" stroke="#1b1d21" stroke-width="${(sw * 2).toFixed(1)}"/>`);
  for (const [x, d, s] of [[-L, S.venstre, -1], [W + R, S.hoejre, 1]]) { if (d == null) continue; const kant = s < 0 ? 0 : W, inde = d <= 14000, xs = inde ? x : s < 0 ? x0 : x1; if (inde) P.push(l([x, Z - fs * 0.8], [x, Z + fs * 5], "#c0392b", 2, `${sw * 10} ${sw * 4}`), tx(x, Z + fs * 5.5, "SKEL", { c: "#a93226", b: 1 })); const y = Z - fs * 2.6; P.push(l([kant, y], [xs, y], "#1f5fa8", 1), ...[kant, xs].map((v) => l([v - fs * 0.35, y - fs * 0.35], [v + fs * 0.35, y + fs * 0.35], "#1f5fa8", 2)), tx((kant + xs) / 2, y + fs * 0.4, `${mt(d)} m${inde ? "" : " →"}`, { c: "#1f5fa8" })); }
  P.push(l([0, Z - fs * 2.6], [W, Z - fs * 2.6], "#333", 1), ...[0, W].map((v) => l([v - fs * 0.35, Z - fs * 2.95], [v + fs * 0.35, Z - fs * 2.25], "#333", 2)), tx(W / 2, Z - fs * 2.2, `${mt(W)} m`));
  // Højder over terræn
  const xk = W * 0.5; P.push(l([xk, Z], [xk, f.top], "#b3261e", 1.2), ...[Z, f.top].map((z) => l([xk - fs * 0.35, z - fs * 0.35], [xk + fs * 0.35, z + fs * 0.35], "#b3261e", 2)), tx(xk + fs * 0.5, (Z + f.top) / 2, `Total ${mt(f.top - Z)} m`, { a: "start", c: "#b3261e", b: 1 }), tx(xk + fs * 0.5, (Z + f.top) / 2 - fs * 1.4, `Facade ${mt(H.facade)} m`, { a: "start", c: "#333" }));
  P.push(tx((Math.max(x0, v0 + op) + Math.min(x1, h0 - op)) / 2 || W / 2, max + fs * 0.5, `Højst ${String(REGLER.hoejde).replace(".", ",")} m over terræn`, { c: "#1a7f37" })); if (S.venstre != null && S.hoejre != null) P.push(tx(x0, top - fs * 0.8, "Skråt højdegrænseplan: 1,4 × afstand til skel", { a: "start", c: "#1a7f37" }));
  const a0 = x0 - fs * 4, b0 = Math.max(x1 + fs * 4, x0 + fs * 26), y0 = Z - fs * 4.2; return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${a0.toFixed(0)} ${(-top - fs * 0.6).toFixed(0)} ${(b0 - a0).toFixed(0)} ${(top + fs * 0.6 - y0).toFixed(0)}" font-family="Helvetica,Arial,sans-serif" role="img" aria-label="${esc(titel || "Højder og skel")}">${P.join("")}</svg>`;
}

/** Arealer pr. etage før og efter byggeriet (m², brutto inkl. ydervægge) og grundens tal. */
export function arealer(m) {
  const n = floorsOf(m), F = nytOgGammelt(m), A = (q) => { try { return r1(polyAreal(omrids(q)) / 1e6); } catch { return null; } }, foerM = F.blandet ? { ...m, annex: undefined, walls: m.walls.filter((w) => w.phase !== "ny") } : m, R = [];
  for (let k = 0; k < n; k++) { const efter = A(k ? levelView(m, k) : m), foer = !F.eksisterende ? 0 : F.blandet ? A(k ? levelView(foerM, k) : foerM) : efter; R.push({ navn: n > 1 ? (k ? levelName(k) : "Stueplan") : "Bolig", foer, efter, nyt: efter != null && foer != null ? r1(efter - foer) : null }); }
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
  for (const r of rum) { r.glas = Math.round(r.glas * 100) / 100; r.pct = r.areal ? r1((r.glas / r.areal) * 100) : 0; r.redning = r.vinduer.some((v) => v.red); r.aabent = false; }
  for (const r of rum) { if (r.aabentTil && !r.vinduer.length && r.aabentTil.vinduer.length) r.aabent = r.aabentTil.navn; delete r.nabo; delete r.aabentTil; }
  // Et køkken uden egne vinduer, der er åbent mod stuen, regnes sammen med det rum
  for (const w of mv.walls || []) if (w.type === "int") for (const o of w.openings || []) if (o.open || o.width >= 1100) { let g; try { g = wallGeom(w); } catch { continue; } const c = [w.x1 + g.ux * o.pos, w.y1 + g.uy * o.pos], [a, b] = [1, -1].map((z) => rum.find((r) => iRum(r.r, c[0] + g.nx * z * 300, c[1] + g.ny * z * 300, 60))); if (a && b && a !== b) for (const [p, q] of [[a, b], [b, a]]) if (p.ophold && !p.vinduer.length && q.vinduer.length) p.aabent = q.navn; }
  return { rum, aabninger: ud, model: mv };
}
/** Punkterne til tjeklisten: [{ id, gruppe, level, title, text }] – brand, dagslys, adgang og højde. */
export function myndighedsTjek(m) {
  const U = [], add = (id, gruppe, level, title, text) => U.push({ id, gruppe, level, title, text }), n = floorsOf(m), H = hoejdeTjek(m), navne = (L) => L.map((r) => r.navn).join(", ");
  // Skrå vægge er en første udgave: plan, rum, arealer og 3D regner rigtigt, men facader, snit og tag bygger på vandrette og lodrette vægge
  const skaeve = (m.walls || []).filter((w) => Math.min(Math.abs(w.x1 - w.x2), Math.abs(w.y1 - w.y2)) > 5).length;
  if (skaeve) add("skraavaeg", "Tegninger", "warn", "Skrå vægge", `${skaeve} ${skaeve === 1 ? "væg er" : "vægge er"} ikke vandret eller lodret. Plan, rum og arealer er rigtige, men facader, snit og tagplan viser dem ikke præcist endnu. Ret de ark i hånden, eller få dem tegnet af en fagperson, før sættet sendes ind.`);
  if (H.margin != null) add("skraa", "Byggeret", H.margin >= 0 ? "ok" : "bad", "Skråt højdegrænseplan", H.margin >= 0 ? `Hele taget er kontrolleret punkt for punkt. Tættest på grænsen er der ${mt(H.margin)} m at give af.` : `Taget er ${mt(-H.margin)} m for højt ${mt(H.punkt.d)} m fra skel, hvor det højst må være ${mt(H.punkt.graense)} m. Flyt huset, sænk taget, eller søg om en helhedsvurdering.`);
  const alle = Array.from({ length: n }, (_, k) => rumTjek(m, k)), R = alle.flatMap((t) => t.rum), uden = R.filter((r) => r.ophold && r.kind !== "koekken" && !r.redning && !r.aabent), mork = R.filter((r) => r.ophold && r.pct < REGLER.dagslys && !r.aabent);
  add("redning", "Brand, lys og adgang", uden.length ? "bad" : "ok", "Redningsåbninger", uden.length ? `${navne(uden)} mangler en redningsåbning til det fri. Den skal være mindst 0,5 m bred og 0,6 m høj, tilsammen 1,5 m, og højst 1,2 m over gulvet.` : "Alle opholds- og soverum har en redningsåbning eller en dør til det fri.");
  add("dagslys", "Brand, lys og adgang", mork.length ? "warn" : "ok", "Dagslys", mork.length ? `${mork.map((r) => `${r.navn} (${String(r.pct).replace(".", ",")} %)`).join(", ")} har mindre glas end 10 % af gulvet. Sæt større vinduer i, eller dokumentér dagslyset med en beregning.` : "Glasarealet er mindst 10 % af gulvet i alle opholdsrum.");
  const rh = m.wallHeight || 2600; add("rumhoejde", "Brand, lys og adgang", rh >= REGLER.rumhoejde ? "ok" : "warn", "Rumhøjde", `${mt(rh)} m. Vejledende mindst 2,30 m i opholdsrum.`);
  const D = alle[0].aabninger.filter((a) => a.dor), bred = D.filter((a) => a.fri >= REGLER.doer); if (D.length) add("adgang", "Brand, lys og adgang", bred.length ? "info" : "warn", "Adgang uden trin", `${bred.length ? `Indgangsdøren har mindst 0,77 m fri bredde.` : "Ingen yderdør har 0,77 m fri bredde. Vælg en bredere hoveddør."} Ved nybyggeri skal der være niveaufri adgang: terrænet hæves ved døren, eller der laves en rampe (terræn er her 0,15 m under gulv).`);
  return U;
}
