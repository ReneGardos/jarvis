// Konstruktion og mængder, der kan regnes direkte ud af modellen: spærplan, gitterspær, fundament, rumfang, laster og beslag.
// Alt er geometri og tommelfingerregler – ikke dimensionering. Statik skal regnes af en ingeniør. Rene funktioner, mål i mm.
import { omrids, polyAreal } from "./inst-grund.js";
import { bounds, estimate, floorsOf, lavAreal, stacked, wallGeom, DECK } from "./cad.js";
import { layersOf, takeoff, thicknessOf } from "./cad-build.js";
import { coverOf } from "./design.js";
import { terraen } from "./terraen.js";
import { outerBox } from "./cad-plan.js";
import { iPolygon } from "./fri-form.js";
import { deckPlates } from "./levels.js";
import { partBase, roofHeightAt, roofModels, roofOH, roofPlan } from "./roof3d.js";

const r1 = (v) => Math.round(v * 10) / 10, r2 = (v) => Math.round(v * 100) / 100;
export const FUND = { bredere: 120, hoejde: 250, frost: 900, sokkelTop: 0, terraen: -150 };   // samme mål som snittene i cad-build.js
export const FORBEHOLD = "Foreløbige tal ud fra modellens geometri. Statik, brand og energi er ikke dokumenteret – skal eftervises af en rådgiver før byggeri.";

const moed = (p, s) => !!(p.joins[s] || p.mur?.[s]);   // støder siden op til en anden del eller til husets mur?
/** Fundamentets underkant (mm): frostfri dybde, eller dybere hvis gulvet er tykt. */
export const fundBund = (m) => Math.min(-FUND.frost, -thicknessOf(layersOf(m.build, "floor")) - 250);

/** Stribefundamenter under ydervæggene: [{ x1,y1,x2,y2, sokkel, bredde, bund, laengde }]. */
export function foundation(m) {
  const bund = fundBund(m);
  const TR = terraen(m), ned = (w) => (TR.maalt ? Math.round(Math.min(bund, Math.min(TR.z(w.x1, w.y1), TR.z(w.x2, w.y2)) - (FUND.frost + FUND.terraen))) : bund);   // på skrå grund: frostfri dybde målt fra det laveste terræn ved væggen
  return (m.walls || []).filter((w) => w.type !== "int").map((w) => ({ x1: w.x1, y1: w.y1, x2: w.x2, y2: w.y2, sokkel: w.thickness || 300, bredde: (w.thickness || 300) + 2 * FUND.bredere, top: ned(w), bund: ned(w) - FUND.hoejde, laengde: wallGeom(w).len, ny: w.phase === "ny" }));
}

/**
 * Spærplan ud fra tagets dele. Pr. del: spærfag med afstand cc, spærlængde langs taget og linjer til tegningen.
 * Valm: spærene bliver kortere mod hjørnerne (skifterspær) – hver længde tælles for sig.
 */
export function rafters(m0, { cc = m0?.spaerCC || 900 } = {}) {
  const m = stacked(m0), RM = roofModels(m);
  if (RM.length > 1) {   // hus og ny tilbygning hver for sig
    const R = RM.map((x) => rafters(x, { cc })); if (R.some((r) => !r)) return null;
    return { ...R[0], dele: R.flatMap((r) => r.dele).map((d, i) => ({ ...d, del: i })), lbm: r1(R.reduce((s, r) => s + r.lbm, 0)), m3: r2(R.reduce((s, r) => s + r.m3, 0)) };
  }
  const plan = roofPlan(m); if (!plan) return null;
  const OH = roofOH(m), pitch = m.roof?.pitch ?? 30, dele = [], P0 = (pitch * Math.PI) / 180;
  if (plan.fri) return friSpaer(m, plan, { cc, OH, pitch });
  for (const p of plan.parts) {
    const X = p.axis === "x", a0 = X ? p.x0 : p.y0, a1 = X ? p.x1 : p.y1, v0 = X ? p.y0 : p.x0, v1 = X ? p.y1 : p.x1, c = (v0 + v1) / 2, half = (v1 - v0) / 2, L = a1 - a0;
    const antal = Math.max(2, Math.ceil(L / cc) + 1), step = L / (antal - 1), us = Array.from({ length: antal }, (_, i) => a0 + i * step), xy = (u, v) => (X ? [u, v] : [v, u]), linjer = [], stk = [];
    const add = (A, B, plan2) => { linjer.push([A, B]); stk.push(Math.round(plan2)); };
    let grader = pitch, type = p.kind;
    if (p.kind === "gable" || p.kind === "hip") {
      const reach = half + OH;
      for (const u of us) for (const s of [-1, 1]) {
        const e = c + s * reach; let r = reach;
        if (p.kind === "hip") r = Math.min(reach, Math.max(300, Math.min(u - a0 + OH, a1 + OH - u)));
        add(xy(u, e), xy(u, e - s * r), r / Math.cos(P0));
      }
      if (p.kind === "hip") for (const [end, d] of [[a0 - OH, 1], [a1 + OH, -1]]) for (let v = c - reach + step; v < c + reach - 1; v += step) { const r = Math.min(reach, Math.max(300, reach - Math.abs(v - c))); add(xy(end, v), xy(end + d * r, v), r / Math.cos(P0)); }
    } else {
      grader = p.kind === "flat" ? 0 : p.lowSide ? 12 : pitch; const run = v1 - v0 + 2 * OH;
      // bjælker/spær på tværs af den korteste led ved fladt tag
      for (const u of us) add(xy(u, v0 - OH), xy(u, v1 + OH), run / Math.cos((grader * Math.PI) / 180));
    }
    const g = {}; for (const s of stk) { const k = Math.ceil(s / 10) * 10; g[k] = (g[k] || 0) + 1; }
    const rygge = p.kind === "gable" ? [[xy(a0 - (moed(p, X ? "x0" : "y0") ? 0 : OH), c), xy(a1 + (moed(p, X ? "x1" : "y1") ? 0 : OH), c)]] : p.kind === "hip" ? [[xy(Math.min(c === c ? a0 + half : a0, (a0 + a1) / 2), c), xy(Math.max(a1 - half, (a0 + a1) / 2), c)]] : [];
    dele.push({ del: p.i, type, akse: p.axis, cc: Math.round(step), fag: antal, spaend: Math.round(2 * half), haeldning: grader, laengder: Object.entries(g).map(([l, a]) => ({ L: +l, antal: a })).sort((x, y) => y.L - x.L), linjer, rygge, omrids: { x0: p.x0 - (moed(p, "x0") ? 0 : OH), x1: p.x1 + (moed(p, "x1") ? 0 : OH), y0: p.y0 - (moed(p, "y0") ? 0 : OH), y1: p.y1 + (moed(p, "y1") ? 0 : OH) }, base: partBase(m, p), kip: p.kind === "flat" ? partBase(m, p) : Math.round(partBase(m, p) + Math.tan((grader * Math.PI) / 180) * (p.kind === "mono" ? v1 - v0 + 2 * OH : half + OH)) });
  }
  const lbm = dele.flatMap((d) => d.laengder).reduce((s, x) => s + (x.L * x.antal) / 1000, 0), rl = layersOf(m.build, "roof").find((l) => /(\d+)×(\d+)/.test(l.navn) && /spær|bjælke/i.test(l.navn)), dim = rl ? /(\d+)×(\d+)/.exec(rl.navn).slice(1).map(Number) : [45, 195];
  return { cc, dele, lbm: r1(lbm), dim, m3: r2((lbm * dim[0] * dim[1]) / 1e6), udhaeng: m.roof?.overhang ?? 400 };
}

/** Spær på et hus med skrå vægge: vinkelret på hver tagkant, klippet til tagfladen. */
function friSpaer(m, plan, { cc, OH, pitch }) {
  const T = plan.fri, p = plan.parts[0], P0 = (pitch * Math.PI) / 180, skraat = p.kind === "gable" || p.kind === "hip", linjer = [], g = {}, rygge = []; let fag = 0, dyb = 0;
  for (const f of T.flader) {
    const K = T.kant, a = K[f.kant], b = K[(f.kant + 1) % K.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]), u = skraat ? [(b[0] - a[0]) / l, (b[1] - a[1]) / l] : p.w >= p.d ? [1, 0] : [0, 1], n = [-u[1], u[0]], S = f.pts.map((q) => q[0] * u[0] + q[1] * u[1]), s0 = Math.min(...S) + 60, s1 = Math.max(...S) - 60, antal = s1 - s0 < cc * 0.8 ? 1 : Math.max(2, Math.ceil((s1 - s0) / cc) + 1);   // smalle felter i en buet væg får ét spær
    for (let i = 0; i < antal; i++) { const s = antal === 1 ? (s0 + s1) / 2 : s0 + ((s1 - s0) * i) / (antal - 1), v = []; f.pts.forEach((q, k) => { const r = f.pts[(k + 1) % f.pts.length], sa = q[0] * u[0] + q[1] * u[1], sb = r[0] * u[0] + r[1] * u[1]; if (sa > s !== sb > s) { const t = (s - sa) / (sb - sa), va = q[0] * n[0] + q[1] * n[1], vb = r[0] * n[0] + r[1] * n[1]; v.push(va + (vb - va) * t); } }); v.sort((x, y) => x - y);
      for (let k = 0; k + 1 < v.length; k += 2) { if (v[k + 1] - v[k] < 300) continue; const xy = (w) => [u[0] * s + n[0] * w, u[1] * s + n[1] * w]; linjer.push([xy(v[k]), xy(v[k + 1])]); fag++; dyb = Math.max(dyb, v[k + 1] - v[k]); const L = Math.ceil((v[k + 1] - v[k]) / (p.kind === "flat" ? 1 : Math.cos(P0)) / 10) * 10; g[L] = (g[L] || 0) + 1; } }
    f.pts.forEach((q, k) => { const r = f.pts[(k + 1) % f.pts.length]; if (skraat && q[2] > partBase(m, p) + 200 && Math.abs(q[2] - r[2]) < 30 && !rygge.some((z) => Math.hypot(z[0][0] - r[0], z[0][1] - r[1]) < 20 || Math.hypot(z[0][0] - q[0], z[0][1] - q[1]) < 20 && Math.hypot(z[1][0] - r[0], z[1][1] - r[1]) < 20)) rygge.push([[q[0], q[1]], [r[0], r[1]]]); });
  }
  const X = T.kant.map((q) => q[0]), Y = T.kant.map((q) => q[1]), laengder = Object.entries(g).map(([L, a]) => ({ L: +L, antal: a })).sort((x, y) => y.L - x.L), lbm = laengder.reduce((s, x) => s + (x.L * x.antal) / 1000, 0), rl = layersOf(m.build, "roof").find((l) => /(\d+)×(\d+)/.test(l.navn) && /spær|bjælke/i.test(l.navn)), dim = rl ? /(\d+)×(\d+)/.exec(rl.navn).slice(1).map(Number) : [45, 195];
  const del = { del: 0, type: p.kind, akse: p.axis, cc, fag, spaend: Math.round(skraat ? 2 * (dyb - OH) : dyb - 2 * OH), haeldning: p.kind === "flat" ? 0 : pitch, laengder, linjer, rygge, omrids: { x0: Math.min(...X), x1: Math.max(...X), y0: Math.min(...Y), y1: Math.max(...Y) }, base: partBase(m, p), fri: true };
  return { cc, dele: [del], lbm: r1(lbm), dim, m3: r2((lbm * dim[0] * dim[1]) / 1e6), udhaeng: m.roof?.overhang ?? 400 };
}

/** Gitterspær (W-spær) for en tagdel med sadeltag: knudepunkter og stænger med længder. */
export function truss(del, { udhaeng = 400 } = {}) {
  if (!del || del.type !== "gable") return null;
  const S = del.spaend, h = S / 2, t = Math.tan((del.haeldning * Math.PI) / 180), z = (x) => t * (h - Math.abs(x)), N = { A: [-h, 0], B: [h, 0], T: [0, z(0)], C: [-S / 6, 0], D: [S / 6, 0], E: [-S / 4, z(-S / 4)], F: [S / 4, z(S / 4)], U1: [-h - udhaeng, -t * udhaeng], U2: [h + udhaeng, -t * udhaeng] };
  const L = (a, b) => Math.round(Math.hypot(N[a][0] - N[b][0], N[a][1] - N[b][1]));
  return { knuder: N, hoejde: Math.round(z(0)), staenger: [["Spærfod", "A", "B"], ["Spærhoved", "U1", "T"], ["Spærhoved", "U2", "T"], ["Gitterstang", "E", "C"], ["Gitterstang", "C", "T"], ["Gitterstang", "T", "D"], ["Gitterstang", "D", "F"]].map(([navn, a, b]) => ({ navn, a, b, L: L(a, b) })) };
}

/** Rumfang (m³): etager, tagrum og i alt – tagrummet lægges sammen felt for felt under tagfladen. */
export function volumes(m0) {
  if (m0.annex && roofModels(m0).length > 1) { const V = roofModels(m0).map((x) => volumes(x)); return { etager: r1(V[0].etager + V[1].etager), tagrum: r1(V[0].tagrum + V[1].tagrum), ialt: r1(V[0].ialt + V[1].ialt) }; }
  const m = stacked(m0), plan = roofPlan(m), b = bounds(m), n = floorsOf(m0), H = m0.wallHeight || 2600; let foot = 0, loft = 0;
  if (plan) { for (const p of plan.parts) { foot += plan.fri ? plan.areal : ((p.x1 - p.x0) * (p.y1 - p.y0)) / 1e6; const nx = Math.max(8, Math.round((p.x1 - p.x0) / 200)), ny = Math.max(8, Math.round((p.y1 - p.y0) / 200)), dx = (p.x1 - p.x0) / nx, dy = (p.y1 - p.y0) / ny, base = partBase(m, p); for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) loft += (Math.max(0, (roofHeightAt(m, plan, p.x0 + (i + 0.5) * dx, p.y0 + (j + 0.5) * dy) ?? base) - base) * (plan.fri && !iPolygon(plan.poly, p.x0 + (i + 0.5) * dx, p.y0 + (j + 0.5) * dy) ? 0 : 1) * dx * dy) / 1e9; } }
  else foot = (b.w * b.d) / 1e6;
  const etager = foot * ((H * n + DECK * (n - 1)) / 1000) - lavAreal(m0) * (((H + DECK) * (n - 1)) / 1000);
  return { etager: r1(etager), tagrum: r1(loft), ialt: r1(etager + loft) };
}

/** Beton og blokke i fundament og gulv (m³). */
export function concrete(m) {
  const f = foundation(m), lag = layersOf(m.build, "floor").find((l) => /beton/i.test(l.navn)), foot = estimate(m).footprintArea;
  const L = f.reduce((s, x) => s + x.laengde, 0) / 1000, strib = f.reduce((s, x) => s + (x.laengde * x.bredde * FUND.hoejde) / 1e9, 0), sokkel = f.reduce((s, x) => s + (x.laengde * x.sokkel * (FUND.sokkelTop - x.top)) / 1e9, 0), dk = m.slab === false || !lag ? 0 : (foot * lag.d) / 1000;
  const daek = deckPlates(m).reduce((s, d) => s + d.rects.reduce((q, r) => q + ((r.x1 - r.x0) * (r.y1 - r.y0)) / 1e6, 0), 0);
  return { laengde_m: r1(L), fundament: r2(strib), sokkelblokke: r2(sokkel), terraendaek: r2(dk), ialt: r2(strib + dk), etagedaek_m2: r1(daek), tykkelse: lag?.d || 0 };
}

/**
 * Last-input til ingeniøren (karakteristiske værdier). Sne: s = μ·sk med sk = 1,0 kN/m² og μ for sadeltag efter EN 1991-1-3.
 * Vind: basisvindtryk ½·ρ·v² med 24 m/s (27 m/s i en zone langs Vesterhavet). Ingen dimensionering.
 */
export function loads(m, { sk = 1.0, vb = 24 } = {}) {
  const g = m.roof?.type === "flat" ? 0 : m.roof?.pitch ?? 30, mu = g <= 30 ? 0.8 : g < 60 ? (0.8 * (60 - g)) / 30 : 0, kg = coverOf(m)?.kg || 45, R = rafters(m), cc = (R?.dele[0]?.cc || 900) / 1000;
  const tag = (kg * 9.81) / 1000 + 0.35, sne = mu * sk, tot = tag / Math.max(0.2, Math.cos((g * Math.PI) / 180)) + sne;
  return { foreloebig: true, sne: { sk, mu: r2(mu), s: r2(sne) }, vind: { vb, qb: r2((0.5 * 1.25 * vb * vb) / 1000) }, tag: { egenlast: r2(tag), daekning_kg: kg }, spaer: { cc_m: r2(cc), linjelast: r2(tot * cc) }, vaeg: { linjelast: r2((tot * ((R?.dele[0]?.spaend || 0) / 1000 + (2 * (R?.udhaeng || 0)) / 1000)) / 2) }, nytte_bolig: 1.5,
    note: "Input til ingeniøren – ikke en eftervisning. Terræn, formfaktorer, lastkombinationer og brudgrænsetilstand mangler." };
}

/** Beslag og fastgørelse efter tommelfingerregler – altid markeret som skøn. */
export function fasteners(m) {
  const q = estimate(m), R = rafters(m), T = takeoff(m, q), qty = (k) => T.rows.find((r) => r.key === k)?.mængde || 0, fag = R ? R.dele.reduce((s, d) => s + d.linjer.length, 0) : 0;
  return [["Gipsskruer (ca. 25 pr. m²)", Math.ceil(qty("gips_m2") * 25), "stk"], ["Murbindere (ca. 5 pr. m²)", (m.build?.ext || "hulmur") === "hulmur" ? Math.ceil(q.extWallArea * 5) : 0, "stk"], ["Spærankre/vinkelbeslag (1 pr. spærende)", fag, "stk"], ["Lægteskruer (1 pr. kryds)", Math.ceil((qty("laegte_lbm") / Math.max(0.3, (R?.dele[0]?.cc || 900) / 1000)) * 1), "stk"], ["Fundamentsbolte/ankre (c/c 1,2 m)", (m.build?.ext === "traeskelet" || m.build?.ext === "clt") ? Math.ceil(q.perimeter / 1.2) : 0, "stk"]].filter((r) => r[1] > 0).map(([post, antal, enhed]) => ({ post, mængde: antal, enhed }));
}

const GRUPPE = [["Beton og fundament", /^(beton_|fundament|kapillar)/], ["Murværk", /mursten|moertel|letbeton|puds/], ["Træ", /^(traeskelet|laegte|spaer|traebekl)/], ["Isolering", /mineraluld|eps/], ["Plader og membraner", /gips|vindspaer|dampsp/], ["Tag", /tagsten|undertag|tagpap/], ["Gulv", /traegulv/], ["Vinduer og døre", /vindue|doer/]];
/** Samlet materialeoversigt: priser fra modellens prisliste, spær fra spærplanen, beslag som skøn. */
export function materials(m) {
  const q = estimate(m), T = takeoff(m, q), R = rafters(m), C = concrete(m), rows = T.rows.map((r) => ({ ...r, gruppe: GRUPPE.find(([, re]) => re.test(r.key))?.[0] || "Andet", kilde: "Beregnet af modellen inkl. spild", egenPris: m.prices?.[r.key] != null }));
  const plus = (gruppe, post, mængde, enhed, kilde) => mængde > 0 && rows.push({ gruppe, post, mængde, enhed, pris: null, beløb: null, kilde });
  if (R) plus("Træ", `Spærtræ ${R.dim.join(" × ")} mm (hvis der ikke bruges fabriksspær)`, r1(R.lbm * 1.05), "lbm", "Spærplanen + 5 % spild");
  plus("Beton og fundament", "Beton i stribefundament (indgår i fundament pr. lbm)", C.fundament, "m³", "Fundamentsplanen");
  if (C.terraendaek) plus("Stål", "Armeringsnet i terrændæk", r1(q.footprintArea * 1.1), "m²", "Skøn: gulvareal + 10 % overlæg");
  for (const f of fasteners(m)) plus("Beslag", f.post, f.mængde, f.enhed, "Skøn (tommelfingerregel)");
  const ord = [...GRUPPE.map((g) => g[0]), "Stål", "Beslag", "Andet"]; rows.sort((a, b) => ord.indexOf(a.gruppe) - ord.indexOf(b.gruppe));
  return { rows, total: T.total, moms: Math.round(T.total * 1.25) };
}

/** Alle nøgletal samlet ét sted. */
export function calcAll(m) {
  const q = estimate(m); let R = null; try { R = rafters(m); } catch {}
  return { q, rum: volumes(m), beton: concrete(m), spaer: R, last: loads(m), fund: { bund: Math.min(fundBund(m) - FUND.hoejde, ...foundation(m).map((f) => f.bund)), bredde: foundation(m)[0]?.bredde || 0 }, forbehold: FORBEHOLD };
}

/** Bebygget areal (m², ydermål) i husets rigtige form – også L og T. En ny tilbygning tæller med. */
export function bebygget(m) { try { const a = polyAreal(omrids(m)) / 1e6; if (a > 1) return Math.round(a * 10) / 10; } catch { /* åben form: skønnes nedenfor */ } const ext = m.walls.filter((w) => w.type !== "int" && w.phase !== "ny"), o = m.annex ? (m.annex.width * m.annex.depth) / 1e6 : 0; let s = 0; const P = loop(ext); if (P) { for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length]; s += a[0] * b[1] - b[0] * a[1]; } const t = ext[0].thickness || 300, per = ext.reduce((q, w) => q + wallGeom(w).len, 0); return Math.abs(s) / 2e6 + (per * t) / 2e6 + (t * t) / 1e6 + o; } const b = outerBox(m); return (b.w * b.d) / 1e6; }
function loop(ext) { if (ext.length < 4) return null; const rest = [...ext], P = [[rest[0].x1, rest[0].y1]]; let p = [rest[0].x2, rest[0].y2]; rest.shift(); while (rest.length) { P.push(p); const i = rest.findIndex((w) => (Math.hypot(w.x1 - p[0], w.y1 - p[1]) < 10) || Math.hypot(w.x2 - p[0], w.y2 - p[1]) < 10); if (i < 0) return null; const w = rest.splice(i, 1)[0]; p = Math.hypot(w.x1 - p[0], w.y1 - p[1]) < 10 ? [w.x2, w.y2] : [w.x1, w.y1]; } return P; }
