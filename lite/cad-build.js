// Konstruktioner: lagopbygning af ydervæg, indervæg, tag/loft og terrændæk med isoleringstykkelse og U-værdi,
// lag i plantegningen og et detaljeret snit med fundament, gulv, vægge, loft, spær, tagdækning og udhæng.
// Rene funktioner (ingen DOM) – alt kan testes i node. Mål i mm, y/z opad.
import { bounds, estimate, section, wallGeom, stacked, DECK, annexRects } from "./cad.js";
import { roofPlan, roofHeightAt, tagTop } from "./roof3d.js";
import { uValue, BR18_U } from "./calc.js";
import { INSULATION } from "./design.js";
import { personSVG, traeOpstalt, udeplan } from "./udeareal.js";
import { lagAf as typeLag, lagU, typeAf, typeMaterialer, typeTykkelse } from "./vaegtyper.js";
import { medNoter } from "./detalje.js";
import { terraen } from "./terraen.js";
import { hoejdeI, iBrug } from "./tagetage.js";
import { vaegEnder } from "./cad-plan.js";

// kind styrer signaturen: insulation (zigzag), masonry (skrå skravering), concrete (prikker), wood, board, membrane, tile, air, clad
const L = (navn, d, lambda, kind, extra = {}) => ({ navn, d, lambda, kind, ...extra });

/** Bibliotek med typiske danske opbygninger. Lag er listet UDEFRA og ind (tag: oppefra og ned, gulv: oppefra og ned). */
export const CONSTRUCTIONS = {
  ext: {
    hulmur: { navn: "Hulmur: tegl + isolering + letbeton", layers: [L("Formur, tegl", 108, 0.6, "masonry"), L("Mineraluld (hulmur)", 190, 0.034, "insulation", { ins: true }), L("Bagmur, letbeton", 100, 0.2, "concrete")] },
    traeskelet: { navn: "Let ydervæg i træ (skeletkonstruktion)", layers: [L("Træbeklædning", 22, 0, "clad", { vent: true }), L("Ventileret hulrum / afstandslister", 25, 0, "air", { vent: true }),
      L("Vindspærreplade", 9, 0.25, "board"), L("Stolper 45×195 + mineraluld", 195, 0.037, "insulation", { ins: true, traeandel: 12 }), L("Dampspærre", 0.2, 0, "membrane"),
      L("Installationslag + mineraluld", 45, 0.037, "insulation", { traeandel: 12 }), L("Gips 2×13", 26, 0.25, "board")] },
    betonsandwich: { navn: "Betonsandwich-element", layers: [L("Forplade, beton", 70, 1.7, "concrete"), L("Mineraluld", 250, 0.034, "insulation", { ins: true }), L("Bagplade, beton", 150, 1.7, "concrete")] },
    clt: { navn: "Massivtræ (CLT) med træfiber", layers: [L("Træbeklædning", 22, 0, "clad", { vent: true }), L("Ventileret hulrum", 25, 0, "air", { vent: true }), L("Træfiberplade", 60, 0.043, "insulation"), L("Træfiber-isolering", 200, 0.038, "insulation", { ins: true }), L("CLT-element", 100, 0.13, "wood")] },
    letbeton: { navn: "Massiv letbeton med facadeisolering", layers: [L("Puds", 10, 1.0, "board"), L("EPS facadeisolering", 200, 0.031, "insulation", { ins: true }), L("Letbeton", 150, 0.2, "concrete"), L("Spartel", 5, 0.5, "board")] },
    skurvaeg: { navn: "Let skurvæg, uisoleret", layers: [L("Træbeklædning", 22, 0.13, "clad"), L("Vindspærre", 0.2, 0, "membrane"), L("Stolper 45×95", 95, 0, "air")] },
    skille: { navn: "Skillevæg i bolig (gips + skelet 70)", layers: [L("Gips 2×13", 26, 0.25, "board"), L("Skelet 70 + mineraluld", 70, 0.037, "insulation", { ins: true, traeandel: 10 }), L("Gips 2×13", 26, 0.25, "board")] },
  },
  int: {
    vaadrum: { navn: "Vådrumsvæg (vådrumsplade + membran)", layers: [L("Gips 13", 13, 0.25, "board"), L("Skelet 95 + mineraluld", 95, 0.037, "insulation", { ins: true, traeandel: 10 }), L("Vådrumsplade 13", 13, 0.25, "board"), L("Vådrumsmembran", 1, 0, "membrane")] },
    let: { navn: "Let skillevæg (stål/træ + gips)", layers: [L("Gips 13", 13, 0.25, "board"), L("Skelet 70 + mineraluld", 70, 0.037, "insulation", { ins: true, traeandel: 10 }), L("Gips 13", 13, 0.25, "board")] },
    letbetonv: { navn: "Letbeton-skillevæg (lyd)", layers: [L("Spartel", 5, 0.5, "board"), L("Letbeton", 100, 0.2, "concrete"), L("Spartel", 5, 0.5, "board")] },
    murvaeg: { navn: "Muret skillevæg", layers: [L("Puds", 5, 1, "board"), L("Mursten", 108, 0.6, "masonry"), L("Puds", 5, 1, "board")] },
  },
  roof: {
    koldtloft: { navn: "Saddeltag med koldt loft (isolering på loftet)", cold: true, layers: [L("Tagsten / tagplader", 30, 0, "tile", { vent: true }), L("Lægter + afstandslister", 50, 0, "air", { vent: true }),
      L("Undertag", 1, 0, "membrane", { vent: true }), L("Spær 45×195 (ventileret tagrum)", 195, 0, "wood", { vent: true, rafter: true }),
      L("Mineraluld på loft", 300, 0.037, "insulation", { ins: true, ceiling: true, traeandel: 6 }), L("Dampspærre", 0.2, 0, "membrane", { ceiling: true }),
      L("Forskalling 22", 22, 0.13, "wood", { ceiling: true }), L("Gips 13", 13, 0.25, "board", { ceiling: true })] },
    varmtag: { navn: "Isoleret tag (skråvæg/rumhøjt)", layers: [L("Tagsten / tagplader", 30, 0, "tile", { vent: true }), L("Lægter + afstandslister", 50, 0, "air", { vent: true }),
      L("Undertag (diffusionsåbent)", 1, 0, "membrane"), L("Spær 45×245 + mineraluld", 245, 0.037, "insulation", { ins: true, rafter: true, traeandel: 10 }),
      L("Mineraluld under spær", 95, 0.037, "insulation", { traeandel: 10 }), L("Dampspærre", 0.2, 0, "membrane"), L("Forskalling 22", 22, 0.13, "wood"), L("Gips 13", 13, 0.25, "board")] },
    fladt: { navn: "Fladt tag (tagpap på isolering)", flat: true, layers: [L("Tagpap 2 lag", 10, 0.2, "membrane"), L("Isolering med fald", 300, 0.036, "insulation", { ins: true }),
      L("Dampspærre", 0.2, 0, "membrane"), L("Krydsfiner 22", 22, 0.13, "wood"), L("Bjælker 45×245 (ventileret)", 245, 0, "wood", { vent: true }), L("Gips 13", 13, 0.25, "board")] },
  },
  floor: {
    terraen: { navn: "Terrændæk (beton på isolering)", layers: [L("Trægulv på strøer", 40, 0.13, "wood"), L("Beton", 100, 1.7, "concrete"), L("EPS isolering", 300, 0.036, "insulation", { ins: true }), L("Kapillarbrydende lag (leca/sten)", 150, 0.6, "concrete", { coarse: true })] },
    gulvvarme: { navn: "Terrændæk med gulvvarme og klinker", layers: [L("Klinker i flexlim", 15, 1.3, "board"), L("Beton med gulvvarmerør", 100, 1.7, "concrete"), L("EPS isolering", 350, 0.036, "insulation", { ins: true }), L("Kapillarbrydende lag (leca/sten)", 150, 0.6, "concrete", { coarse: true })] },
    traebjaelke: { navn: "Trædæk over krybekælder", layers: [L("Gulvbrædder", 22, 0.13, "wood"), L("Bjælker 45×245 + mineraluld", 245, 0.037, "insulation", { ins: true, traeandel: 10 }), L("Vindspærreplade", 9, 0.25, "board")] },
  },
};
export const DEFAULT_BUILD = { ext: "hulmur", int: "let", roof: "koldtloft", floor: "terraen", ins: {} };
const PART_U = { ext: "vaeg", roof: "tag", floor: "gulv", int: "vaeg" };
const REQ = { ext: BR18_U.nybyggeri.vaeg, roof: BR18_U.nybyggeri.tag, floor: 0.20 }; // BR18 bilag 2 tabel 1 (terrændæk 0,20)

/** Lagene for en bygningsdel med brugerens isoleringstykkelse (build.ins[part] = mm for hovedisoleringen). */
export function layersOf(build = DEFAULT_BUILD, part) {
  const b = { ...DEFAULT_BUILD, ...(build || {}) };
  const c = CONSTRUCTIONS[part]?.[b[part]] || Object.values(CONSTRUCTIONS[part])[0];
  const ins = b.ins?.[part];
  const im = INSULATION[b.insMat];
  return c.layers.map((l) => {
    let x = l.ins && ins > 0 ? { ...l, d: Math.round(ins), navn: l.navn.replace(/\d+(?=\s|$)/, String(Math.round(ins))) } : { ...l };
    // valgt isoleringsmateriale på hovedisoleringen (ikke facade-EPS i letbeton eller træfiber i CLT, hvis brugeren ikke har valgt)
    if (im && x.ins) x = { ...x, lambda: im.lambda, navn: /\+/.test(x.navn) ? x.navn.replace(/mineraluld|træfiber-isolering|eps( isolering)?/i, im.navn.toLowerCase()) : `${im.navn} ${x.d} mm`, insMat: b.insMat };
    return x;
  });
}
export const constructionOf = (build, part) => CONSTRUCTIONS[part]?.[{ ...DEFAULT_BUILD, ...(build || {}) }[part]] || Object.values(CONSTRUCTIONS[part])[0];

/** Samlet tykkelse (mm), hvor ventilerede lag tæller med i væggen (ikke for tag, hvor de ligger på spærene). */
export const thicknessOf = (layers) => Math.round(layers.reduce((s, l) => s + l.d, 0));

/** Tagets tykkelse oven på spærenes underside: d vinkelret på fladen, v lodret (mm). 0 uden valgt konstruktion. Samme tal i snit, facade, 3D, STEP og IFC. */
export function roofThickness(m) {
  if (!m?.build) return { d: 0, v: 0 };
  const rl = layersOf(m.build, "roof"), flat = !m.roof?.type || m.roof.type === "flat";
  if (flat) { const d = thicknessOf(rl); return { d, v: d }; }
  const d = (rl.find((l) => l.rafter)?.d ?? 195) + rl.filter((l) => l.vent && !l.rafter).reduce((s, l) => s + l.d, 0);
  return { d, v: d / Math.cos(((m.roof.pitch ?? 30) * Math.PI) / 180) };
}

/** U-værdi. Lag uden for et ventileret hulrum tæller ikke (DS/EN ISO 6946); koldt loft regnes kun på loftslagene. */
export function uOf(build, part) {
  const ls = layersOf(build, part), c = constructionOf(build, part);
  const used = c.cold ? ls.filter((l) => l.ceiling) : ls.filter((l) => !l.vent);
  const r = uValue(used.map((l) => ({ navn: l.navn, d_mm: l.d, lambda: l.lambda, traeandel: l.traeandel || 0 })), PART_U[part]);
  return { U: Math.round(r.U * 1000) / 1000, krav: REQ[part] ?? null, ok: REQ[part] ? r.U <= REQ[part] : null };
}

/** Lagene i netop denne væg: dens egen vægtype (w.vt), ellers husets fælles opbygning. */
export function vaegLag(m, w) { const t = typeAf(m, w?.vt); return t ? typeLag(t) : layersOf(m?.build, w?.type === "int" ? "int" : "ext"); }
export const vaegU = (m, w) => { const t = typeAf(m, w?.vt); return t ? lagU(typeLag(t)) : uOf(m?.build, w?.type === "int" ? "int" : "ext").U; };
/** Nettoareal (m²) af vægge med egen type: { typer: [{ t, del, areal }], ext, int } hvor ext/int er andelen af alle vægge i den del. */
export function typedeFlader(m) {
  const alle = { ext: 0, int: 0 }, egne = { ext: 0, int: 0 }, G = new Map(); if (!(m?.walls || []).some((w) => w.vt) && !Object.values(m?.levels || {}).some((l) => (l?.walls || []).some((w) => w.vt))) return { typer: [], ext: 0, int: 0 };
  const s = stacked(m), H = s.wallHeight || 2600;
  for (const w of s.walls || []) { let g; try { g = wallGeom(w); } catch { continue; } const del = w.type === "int" && !w.facade ? "int" : "ext", A = Math.max(0, (g.len * (w.h || H)) / 1e6 - (w.openings || []).reduce((q, o) => q + ((o.width || 0) * (o.height || 0)) / 1e6, 0)), t = typeAf(m, w.vt); alle[del] += A; if (t) { egne[del] += A; const e = G.get(t.id) || { t, del, areal: 0 }; e.areal += A; G.set(t.id, e); } }
  return { typer: [...G.values()], ext: alle.ext ? egne.ext / alle.ext : 0, int: alle.int ? egne.int / alle.int : 0 };
}

/** Kort oversigt over alle bygningsdele (til UI og chat). */
export function buildSummary(build, m = null) {
  const F = m ? typedeFlader(m) : null;
  return ["ext", "roof", "floor", "int"].map((part) => {
    // Har alle vægge i delen deres egen type, er det den mest brugte type, der gælder – ikke en opbygning, ingen væg har
    const egen = F?.[part] > 0.999 ? F.typer.filter((x) => x.del === part).sort((a, b) => b.areal - a.areal)[0]?.t : null;
    if (egen) { const ls = typeLag(egen), U = lagU(ls), krav = REQ[part] ?? null; return { part, navn: egen.navn, tykkelse: thicknessOf(ls), isolering: ls.find((l) => l.ins)?.d || 0, U, krav, ok: krav ? U <= krav : null, layers: ls }; }
    const ls = layersOf(build, part), u = uOf(build, part), main = ls.find((l) => l.ins);
    return { part, navn: constructionOf(build, part).navn, tykkelse: thicknessOf(ls), isolering: main?.d || 0, ...u, layers: ls };
  });
}

/**
 * Varmetab gennem klimaskærmen (transmission) – groft efter DS 418: H = Σ U·A + Ψ·L. Graddage 2906 (dansk referenceår).
 * Vinduer/døre antages U 0,9/1,2 (nye energiruder), fundament Ψ 0,12 W/mK. Ventilation og solindfald er ikke med.
 */
export function heatLoss(m, { uWin = 0.9, uDoor = 1.2, psi = 0.12, gd = 2906, krPrKwh = 1.0 } = {}) {
  const q = estimate(m), s = Object.fromEntries(buildSummary(m.build, m).map((x) => [x.part, x]));
  const F = typedeFlader(m), uExt = (F.ext > 0.999 ? 0 : s.ext?.U || 0) * (1 - F.ext) + F.typer.filter((x) => x.del === "ext").reduce((a, x) => a + lagU(typeLag(x.t)) * x.areal, 0) / Math.max(0.01, F.typer.filter((x) => x.del === "ext").reduce((a, x) => a + x.areal, 0)) * F.ext;   // vægge med egen type vægtes efter areal
  const parts = [
    { key: "ext", navn: "Ydervægge", A: q.extWallArea, U: Math.round(uExt * 1000) / 1000 },
    { key: "roof", navn: "Loft/tag", A: q.footprintArea, U: s.roof?.U || 0 },
    { key: "floor", navn: "Gulv", A: q.footprintArea, U: s.floor?.U || 0 },
    { key: "win", navn: "Vinduer", A: q.windowArea, U: uWin },
    { key: "door", navn: "Døre", A: q.doorArea, U: uDoor },
    { key: "fund", navn: "Fundament (linjetab)", A: q.perimeter, U: psi, linje: true },
  ].map((p) => ({ ...p, H: Math.round(p.A * p.U * 10) / 10 }));
  const H = parts.reduce((a, p) => a + p.H, 0), kwh = Math.round((H * gd * 24) / 1000);
  return { parts: parts.map((p) => ({ ...p, andel: H ? p.H / H : 0 })), H: Math.round(H * 10) / 10, kwh, kr: Math.round(kwh * krPrKwh), pr_m2: q.footprintArea ? Math.round(kwh / q.footprintArea) : 0 };
}

/** Sæt opbygning på modellen: ydervæggenes tykkelse = opbygningens tykkelse (centerlinjen bevares). Ny model. */
export function applyBuild(m, build) {
  const b = { ...DEFAULT_BUILD, ...(m.build || {}), ...(build || {}), ins: { ...(m.build?.ins || {}), ...(build?.ins || {}) } };
  const tExt = thicknessOf(layersOf(b, "ext")), tInt = thicknessOf(layersOf(b, "int"));
  // Vægge med egen type beholder den. Vælges en ny fælles opbygning, slipper de vægge, der fulgte med "alle ydervægge/indervægge".
  const skift = (p) => !!m.build && !!build && (build[p] !== undefined && (build[p] !== (m.build[p] ?? DEFAULT_BUILD[p]) || Object.keys(build).every((k) => k === p || k === "ins")) || b.ins?.[p] !== m.build.ins?.[p] || (build.insMat !== undefined && build.insMat !== m.build.insMat)), std = m.vstd ? { ...m.vstd } : null, slip = {};
  if (std) for (const p of ["ext", "int"]) if (std[p] && skift(p)) { slip[p] = std[p]; delete std[p]; }
  const ud = { ...m, build: b, walls: (m.walls || []).map((w) => { const p = w.type === "int" ? "int" : "ext", t = w.vt && w.vt !== slip[p] ? typeAf(m, w.vt) : null; if (t) return { ...w, thickness: typeTykkelse(t) }; const { vt, ...r } = w; return { ...r, thickness: p === "int" ? tInt : tExt }; }) };
  if (std) { if (std.ext || std.int) ud.vstd = std; else delete ud.vstd; }
  return ud;
}

/**
 * Opbygning til et hus, der er tegnet op efter en plantegning: den samlede tykkelse skal passe med de vægge, der står på tegningen (mm).
 * Hovedisoleringen strækkes eller klemmes, så summen stemmer. Hvilke materialer væggen er lavet af, kan ikke ses på en plan – det er et gæt, tykkelsen er ikke.
 * Ydervæg: hulmur, hvis tykkelsen kan være en hulmur (langt det almindeligste i danske huse) – ellers den type, der ligger nærmest. null, hvis intet passer.
 */
export function buildForTykkelse(ext, int) {
  const valg = (part, mm, foretruk) => { if (!(mm > 0)) return null; let best = null;
    for (const [k, c] of Object.entries(CONSTRUCTIONS[part])) { if (k === "vaadrum" || (part === "ext" && k === "skille")) continue;   // vådrumsvæg og lejlighedsskel vælges ikke for et helt hus
      const fast = c.layers.filter((l) => !l.ins).reduce((a, l) => a + l.d, 0), harIns = c.layers.some((l) => l.ins), std = thicknessOf(c.layers), ins = Math.round(mm - fast);
      if (harIns ? ins < 45 || ins > 500 : Math.abs(mm - std) > 8) continue; const afstand = k === foretruk ? -1 : harIns ? Math.abs(mm - std) + 8 : Math.abs(mm - std);
      if (!best || afstand < best.afstand) best = { k, ins: harIns ? ins : 0, afstand }; }
    return best; };
  const e = valg("ext", ext, "hulmur"), i = valg("int", int, ""), b = { ins: {} };   // indervæg: en muret eller letbeton-væg, hvis tykkelsen passer på få mm – ellers let væg med isolering, der passer
  if (e) { b.ext = e.k; if (e.ins) b.ins.ext = e.ins; } if (i) { b.int = i.k; if (i.ins) b.ins.int = i.ins; }
  return e || i ? b : null;
}

// ---------------- Lag i plantegningen ----------------
/** Hvilken side af en ydervæg vender ud? +1 = venstre normal (nx,ny) peger væk fra bygningens midte. */
export function outwardSign(w, m) {
  const g = wallGeom(w), mx = (w.x1 + w.x2) / 2, my = (w.y1 + w.y2) / 2;
  // Husets facade over en udestue, garage eller lav fløj: udad er mod den lave del
  if (w.facade || w.naht) { const r = annexRects(m).map((q) => [(q.x0 + q.x1) / 2, (q.y0 + q.y1) / 2]).sort((p, q) => Math.hypot(p[0] - mx, p[1] - my) - Math.hypot(q[0] - mx, q[1] - my))[0]; if (r) return (r[0] - mx) * g.nx + (r[1] - my) * g.ny >= 0 ? 1 : -1; }
  // Virker også for L-, T- og U-huse: er punktet lige uden for væggen (venstre normal) inde i huset? (stråle-test mod alle ydervægge)
  const ext = (m.walls || []).filter((x) => x.type !== "int" && x.phase !== "ny");
  if (ext.length >= 4 && w.phase !== "ny") {
    const px = mx + g.nx * ((w.thickness || 300) / 2 + 60), py = my + g.ny * ((w.thickness || 300) / 2 + 60);
    let c = false;
    for (const e of ext) if ((e.y1 > py) !== (e.y2 > py) && px < ((e.x2 - e.x1) * (py - e.y1)) / (e.y2 - e.y1) + e.x1) c = !c;
    return c ? -1 : 1;
  }
  const b = bounds(m), cx = (b.minX + b.maxX) / 2, cy = (b.minY + b.maxY) / 2;
  return (mx - cx) * g.nx + (my - cy) * g.ny >= 0 ? 1 : -1;
}

/** Zigzag (isoleringssignatur) langs en strimmel fra a til b med bredden t. Returnerer punkter. */
export function zigzag(a, b, t, along = null) {
  const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy);
  if (len < 1 || t < 10) return [];
  const ux = dx / len, uy = dy / len, nx = -uy, ny = ux, step = Math.max(t * 0.55, 20), half = t * 0.45;
  const pts = [];
  for (let s = 0, k = 0; s <= len + 0.1; s += step / 2, k++) pts.push([a[0] + ux * s + nx * half * (k % 2 ? 1 : -1), a[1] + uy * s + ny * half * (k % 2 ? 1 : -1)]);
  return pts;
}

/** Lag i plan for alle vægge (springer åbninger over): { lines: [[p0,p1]], zig: [[pts]], hatch: [[p0,p1]] }. */
export function planLayers(m) {
  const out = { lines: [], zig: [], hatch: [] };
  if (!m.build) return out;
  for (const w of m.walls || []) {
    let g; try { g = wallGeom(w); } catch { continue; }
    const part = w.type === "int" ? "int" : "ext";
    const ls = vaegLag(m, w), T = w.thickness || thicknessOf(ls), tot = thicknessOf(ls);
    const sgn = part === "ext" ? outwardSign(w, m) : w.vende ? -1 : 1;
    // Solide stykker af væggen mellem åbningerne
    const ops = [...(w.openings || [])].sort((a, b) => a.pos - b.pos), spans = [];
    const [fra, til] = part === "int" ? vaegEnder(m, w, g) : [0, g.len];   // indervæggens lag går ikke ind i ydervæggen
    let cur = Math.max(0, fra); for (const o of ops) { if (o.pos - o.width / 2 > cur) spans.push([cur, o.pos - o.width / 2]); cur = o.pos + o.width / 2; }
    if (cur < Math.min(g.len, til)) spans.push([cur, Math.min(g.len, til)]);
    const pt = (d, off) => [w.x1 + g.ux * d + g.nx * off, w.y1 + g.uy * d + g.ny * off];
    let edge = T / 2; // start på ydersiden
    ls.forEach((l, i) => {
      const t = (l.d / tot) * T, o0 = edge, o1 = edge - t; edge = o1;
      const s0 = sgn * o0, s1 = sgn * o1;
      for (const [a, b] of spans) {
        if (i < ls.length - 1 && t > 0.5) out.lines.push([pt(a, s1), pt(b, s1)]);
        const mid = (s0 + s1) / 2;
        if (l.kind === "insulation" && t >= 25 && (part === "ext" || w.vt)) out.zig.push(zigzag(pt(a + 20, mid), pt(b - 20, mid), Math.abs(t)));
        if (l.kind === "masonry" || l.kind === "concrete") {
          const step = l.kind === "masonry" ? 120 : 200;
          for (let d = a + step / 2; d < b - 20; d += step) out.hatch.push([pt(d, s0), pt(Math.min(b, d + Math.abs(t) * 0.8), s1)]);
        }
      }
    });
  }
  return out;
}

// ---------------- Detaljeret snit ----------------
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const FILL = { masonry: "#e9d3c4", concrete: "#e3e3df", insulation: "#fff7c2", wood: "#f1dfc0", board: "#f4f4f4", membrane: "none", tile: "#9c4a36", air: "none", clad: "#e2c9a2" };
const dk = (v, d = 0) => Number(v).toFixed(d).replace(".", ",");
const fmt = (l) => (/\d/.test(l.navn) || l.kind === "membrane" ? esc(l.navn) : `${esc(l.navn)} ${dk(l.d)} mm`);

/**
 * Detaljesnit på tværs af rygningen: fundament, terrændæk, vægge med lag, loft, spær, tagdækning, udhæng,
 * isoleringstykkelser og U-værdier. Returnerer SVG-tekst.
 */
/** Snittets nøgle til noter: A, B, C – eller d1, d2 for detaljerne. */
export const snitArk = ({ title = "Snit A-A", detail = 0 } = {}) => "s:" + (detail ? "d" + detail : title.slice(-1));
export const detailSectionSVG = (m, o = {}) => medNoter(snitRaa(m, o), m, snitArk(o));
/** mst: målestokken på papiret – teksten bliver ca. 2,7 mm. ark: uden overskrift (den står på arket). rum: [{ u, z, navn }] skrives i rummene. */
function snitRaa(m, { title = "Snit A-A", axis = null, frac = 0.5, detail = 0, mst = 50, ark = false, rum = null, henvis = null } = {}) {   // henvis: { 1: "D-20", 2: "D-22" } = arket, hvor detaljen er tegnet
  const tq = Math.max(0.6, mst / 50);
  const m0 = m; m = stacked(m);
  const build = { ...DEFAULT_BUILD, ...(m.build || {}) };
  // Med tilbygning: huset snittes for sig (frac regnes om fra hele tegningen), tilbygningen tegnes ved siden af i rødt
  const nyWalls = (m.walls || []).filter((w) => w.phase === "ny" && w.type !== "int");
  const mFull = m;
  if (m.annex && nyWalls.length) {
    const bf = bounds(m), main = { ...m, walls: m.walls.filter((w) => w.phase !== "ny") }, bm = bounds(main);
    const ax = axis || section(main).axis, pos = ax === "x" ? bf.minX + bf.w * (frac ?? 0.5) : bf.minY + bf.d * (frac ?? 0.5);
    frac = ax === "x" ? (pos - bm.minX) / Math.max(1, bm.w) : (pos - bm.minY) / Math.max(1, bm.d); axis = ax; m = main;
  }
  // Udestue i et hus med flere etager: huset snittes for sig (udestuen er let og i ét plan), og udestuen tegnes til som omrids
  let UD = null, FL = [];
  if (m._stacked && annexRects(m).length && !(m.annex && nyWalls.length)) {
    const rects = annexRects(m), seams = m.walls.filter((w) => w.facade), onSeam = (w) => seams.some((q) => Math.abs(w.x1 - w.x2) < 5 === Math.abs(q.x1 - q.x2) < 5 && (Math.abs(q.x1 - q.x2) < 5 ? Math.abs(w.x1 - q.x1) : Math.abs(w.y1 - q.y1)) < 120);
    const eb = bounds({ walls: m.walls.filter((w) => w.type !== "int" && !w.annex) }), kl = (v, a, b) => Math.max(a, Math.min(b, v)), klip = (w) => ({ ...w, x1: kl(w.x1, eb.minX, eb.maxX), x2: kl(w.x2, eb.minX, eb.maxX), y1: kl(w.y1, eb.minY, eb.maxY), y2: kl(w.y2, eb.minY, eb.maxY) });
    const main = { ...m, roofParts: (m.roofParts || []).filter((r) => !r.tilbyg), walls: [...m.walls.filter((w) => !w.annex && !w.facade && !(w.type === "int" && onSeam(w))), ...seams.map(klip).map((w) => ({ ...w, type: "ext", facade: undefined, z0: 0, h: undefined, floor: undefined }))] };
    const bf = bounds(m), bm = bounds(main), ax = axis || section(main).axis, raa = ax === "x" ? bf.minX + bf.w * (frac ?? 0.5) : bf.minY + bf.d * (frac ?? 0.5), pos = ax === "x" ? kl(raa, bm.minX + 500, bm.maxX - 500) : kl(raa, bm.minY + 500, bm.maxY - 500);   // snittet går altid gennem selve huset
    const hits = rects.filter((r) => r.floej && (ax === "x" ? pos > r.x0 && pos < r.x1 : pos > r.y0 && pos < r.y1));
    if (hits.length) { const rp = roofPlan(m), tyk = roofThickness(m).v || 260; FL = hits.map((r) => { const a = ax === "x" ? r.y0 : r.x0, z = ax === "x" ? r.y1 : r.x1, tag = []; for (let u = a - 1000; u <= z + 1000; u += 50) { const h = roofHeightAt(mFull, rp, ax === "x" ? pos : u, ax === "x" ? u : pos, (p) => p.lav || p.tilbyg); if (h != null) tag.push([u, h]); } return { a, z, h: m.floorHeight || 2600, tag, tyk }; }); }
    const hit = rects.find((r) => !r.floej && (ax === "x" ? pos > r.x0 && pos < r.x1 : pos > r.y0 && pos < r.y1));
    frac = ax === "x" ? (pos - bm.minX) / Math.max(1, bm.w) : (pos - bm.minY) / Math.max(1, bm.d); axis = ax; m = main;
    if (hit) UD = { a: ax === "x" ? hit.y0 : hit.x0, z: ax === "x" ? hit.y1 : hit.x1, h: m.floorHeight || 2600, gar: !!hit.gar, navn: hit.gar ? "Garage" : (mFull.meta?.tilbygning || [])[0] || "Udestue" };
  }
  const s = section(m, axis, frac); // standard: vinkelret på rygningen gennem midten
  const H = m.wallHeight || 2600, roof = m.roof || { type: "gable", pitch: 30 };
  const extCuts = s.cuts.filter((c) => (c.vt ? c.type !== "int" : c.th >= 200)).sort((a, b) => a.u - b.u);
  const intCuts = s.cuts.filter((c) => (c.vt ? c.type === "int" : c.th < 200));
  const left = extCuts[0] || { u: 0, th: 400 }, right = extCuts[extCuts.length - 1] || { u: s.width, th: 400 };
  const lagI = (c, del) => vaegLag(m, { vt: c.vt, type: del }), extL = lagI(left, "ext"), floorL = layersOf(build, "floor"), roofL = layersOf(build, "roof");
  const rc = constructionOf(build, "roof"), tExt = left.th, totExt = thicknessOf(extL);
  const outL = left.u - tExt / 2, outR = right.u + right.th / 2, inL = left.u + tExt / 2, inR = right.u - right.th / 2;
  const P = [], defs = [], labels = [];
  // Tilbygningen i snittet: den nye ydervæg der skæres, og hvilken side af huset den ligger på
  let AX = null;
  if (mFull.annex && nyWalls.length) {
    const a = mFull.annex, cut = [];
    for (const w of nyWalls) {
      const p0 = s.axis === "x" ? w.x1 : w.y1, p1 = s.axis === "x" ? w.x2 : w.y2;
      if (Math.abs(p1 - p0) <= 1 || Math.min(p0, p1) - 1 > s.pos || s.pos > Math.max(p0, p1) + 1) continue;
      const t = (s.pos - p0) / (p1 - p0), hx = s.axis === "x" ? w.y1 + (w.y2 - w.y1) * t : w.x1 + (w.x2 - w.x1) * t;
      let g; try { g = wallGeom(w); } catch { continue; }
      let gap = null; for (const o of w.openings || []) if (Math.abs(o.pos - t * g.len) <= o.width / 2) { gap = { sill: o.sill || 0, h: o.height, type: o.type }; break; }
      cut.push({ u: hx - s.h0, th: w.thickness || 400, gap });
    }
    const far = cut.sort((p, q) => Math.abs(q.u - s.width / 2) - Math.abs(p.u - s.width / 2))[0];
    if (far && (far.u < left.u - 200 || far.u > right.u + 200)) {
      const dirA = far.u < left.u ? -1 : 1, fOut = far.u + dirA * far.th / 2, fIn = far.u - dirA * far.th / 2, hOut = dirA < 0 ? outL : outR;
      AX = { a, far, dirA, fOut, fIn, hOut, min: Math.min(fOut, hOut), max: Math.max(fOut, hOut) };
    }
  }
  const floejU = FL.flatMap((f) => [f.a - s.h0 - left.th / 2 - (roof.overhang ?? 400), f.z - s.h0 + left.th / 2 + (roof.overhang ?? 400)]);
  const exL = floejU.length ? Math.min(outL, ...floejU) : AX ? Math.min(outL, AX.min - (AX.a.roof?.overhang ?? 300)) : outL, exR = floejU.length ? Math.max(outR, ...floejU) : AX ? Math.max(outR, AX.max + (AX.a.roof?.overhang ?? 300)) : outR;
  const pitch = (roof.pitch ?? 30) * Math.PI / 180, oh = roof.overhang ?? 500;
  const flat = rc.flat || roof.type === "flat" || !roof.type;
  // Vinkelhus: går snittet kun gennem én fløj, er det den fløjs rygning og bredde, der bestemmer taget – ikke hele rammen
  const rpl0 = flat ? null : roofPlan(m), solo = rpl0 && rpl0.parts.length > 1 ? ((q) => (q.length === 1 ? q[0] : null))(rpl0.parts.filter((q) => (s.axis === "x" ? q.x0 - 1 <= s.pos && s.pos <= q.x1 + 1 : q.y0 - 1 <= s.pos && s.pos <= q.y1 + 1))) : null;
  const along = !flat && !(solo ? solo.axis === s.axis : s.slopesAcross); // snittet går på langs af rygningen
  const bb = bounds(m);
  const mono = roof.type === "mono" || roof.type === "shed";
  const id = "h" + Math.random().toString(36).slice(2, 7);
  defs.push(`<pattern id="${id}m" width="80" height="80" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="80" stroke="#b07a5a" stroke-width="10"/></pattern>`,
    `<pattern id="${id}c" width="90" height="90" patternUnits="userSpaceOnUse"><circle cx="20" cy="25" r="7" fill="#8a8a85"/><circle cx="65" cy="60" r="5" fill="#8a8a85"/><circle cx="50" cy="15" r="4" fill="#8a8a85"/></pattern>`,
    `<pattern id="${id}g" width="160" height="160" patternUnits="userSpaceOnUse"><circle cx="40" cy="40" r="28" fill="none" stroke="#8a8a85" stroke-width="8"/><circle cx="120" cy="110" r="22" fill="none" stroke="#8a8a85" stroke-width="8"/></pattern>`,
    `<pattern id="${id}w" width="60" height="60" patternUnits="userSpaceOnUse" patternTransform="rotate(-30)"><line x1="0" y1="30" x2="60" y2="30" stroke="#c9a77a" stroke-width="6"/></pattern>`);
  const fillOf = (l) => l.kind === "masonry" ? `url(#${id}m)` : l.kind === "concrete" ? `url(#${id}${l.coarse ? "g" : "c"})` : l.kind === "wood" ? `url(#${id}w)` : FILL[l.kind] || "none";
  const Y = (z) => -z;
  const rect = (x0, z0, x1, z1, l, extra = "") => {
    const x = Math.min(x0, x1), w = Math.abs(x1 - x0), y = Y(Math.max(z0, z1)), h = Math.abs(z1 - z0);
    if (w < 0.5 || h < 0.5) return;
    if (l.kind !== "membrane") P.push(`<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" fill="${l.kind === "insulation" ? FILL.insulation : FILL[l.kind] || "none"}" stroke="#333" stroke-width="6" ${extra}/>`);
    if (["masonry", "concrete", "wood"].includes(l.kind)) P.push(`<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" fill="${fillOf(l)}" stroke="none"/>`);
  };
  const zig = (a, b, t) => { const z = zigzag(a, b, t); if (z.length) P.push(`<polyline points="${z.map(([x, y]) => `${x.toFixed(1)},${Y(y).toFixed(1)}`).join(" ")}" fill="none" stroke="#8a7a2a" stroke-width="7"/>`); };
  const line = (x0, z0, x1, z1, st = "#333", w = 6, dash = "") => P.push(`<line x1="${x0.toFixed(1)}" y1="${Y(z0).toFixed(1)}" x2="${x1.toFixed(1)}" y2="${Y(z1).toFixed(1)}" stroke="${st}" stroke-width="${w}" ${dash ? `stroke-dasharray="${dash}"` : ""}/>`);
  const poly = (pts, fill, st = "#333", w = 6) => P.push(`<polygon points="${pts.map(([x, z]) => `${x.toFixed(1)},${Y(z).toFixed(1)}`).join(" ")}" fill="${fill}" stroke="${st}" stroke-width="${w}"/>`);
  const note = (x, z, tx, tz, lines, anchor = "start") => { labels.push({ x, z, tx, tz, lines, anchor }); };

  // Terræn og fundament
  const floorT = thicknessOf(floorL), WZ0 = 0; // terræn 150 mm under gulv, når intet andet er målt; soklen når op i niveau med gulvet
  const TR = terraen(m), jz = (u) => (s.axis === "x" ? TR.z(s.pos, u + s.h0) : TR.z(u + s.h0, s.pos)), gz = Math.round(jz(exR)), frost = (u) => Math.round(Math.min(-900, -floorT - 250, jz(u) - 750)), hz = Math.min(-1500, TR.maalt ? Math.min(frost(exL), frost(exR)) - 600 : -1500);   // fundamentet skal mindst 0,9 m under terræn i alt (frostfri dybde)
  if (TR.maalt) { const bd = Math.min(-1550, hz - 100), ind = (u) => Math.min(-150, jz(u)), L0 = [[exL - 2500, jz(exL - 2500)], [outL, jz(outL)]], R0 = [[outR, jz(outR)], [exR + 2500, jz(exR + 2500)]]; P.push(`<polygon points="${[...L0, [outL, ind(outL)], [outR, ind(outR)], ...R0, [exR + 2500, bd], [exL - 2500, bd]].map(([x, z]) => `${x.toFixed(0)},${Y(z).toFixed(0)}`).join(" ")}" fill="#efe9dc"/>`); for (const [p, q] of [L0, R0]) line(p[0], p[1], q[0], q[1], "#6b5b3e", 14); }
  else {
  P.push(`<rect x="${(exL - 2500).toFixed(0)}" y="${Y(gz)}" width="${(exR - exL + 5000).toFixed(0)}" height="1400" fill="#efe9dc"/>`);
  line(exL - 2500, gz, exR + 2500, gz, "#6b5b3e", 14); }
  // Omgivelser: havens træer ved siden af huset og en person, så man kan se størrelsen (ikke i detaljerne)
  let UG = null; if (!detail) { try { UG = udeplan(m0); if (!UG.have) UG = null; } catch { UG = null; } }
  if (UG) { const T = UG.traeer.map((t) => ({ t, u: (s.axis === "x" ? t.y : t.x) - s.h0 })); const q = T.filter((k) => k.u < outL).sort((a, b) => b.u - a.u)[0] || T[0]; if (q) P.push(traeOpstalt(Math.round(exL - 1900), { ...q.t, d: Math.min(q.t.d, 2600), h: Math.min(q.t.h, H + 2200) }, Math.round(jz(exL - 1900)), Y, { svag: true }));   /* kun til venstre – til højre står koterne */ P.push(personSVG(Math.round(exL - 700), Math.round(jz(exL - 700)), Y)); }
  for (const [o, i] of [[outL, inL], [outR, inR]]) {
    const x0 = Math.min(o, i), x1 = Math.max(o, i), fb = frost(o);
    rect(x0, WZ0, x1, fb, { kind: "concrete" });                             // sokkel/letklinkerblokke
    rect(x0 - 120, fb, x1 + 120, fb - 250, { kind: "concrete" });            // fundament
    if (x1 - x0 >= 280) { rect(x0 + 100, WZ0, x1 - 100, -400, { kind: "insulation" }); zig([(x0 + x1) / 2, -380], [(x0 + x1) / 2, WZ0 - 20], x1 - x0 - 200); } // isoleringskerne i sokkelblokkene
  }
  note(outL - 60, -1000, outL - 1900, -1250, ["Stribefundament og sokkel", "sokkelblokke med isoleringskerne", ...(TR.maalt ? [`terræn her i kote ${dk(jz(outL) / 1000, 2).replace("-", "−")}`, "fundament mindst 0,9 m under terræn"] : ["sokkel 150 mm over terræn"])], "start");
  // Terrændæk
  let z = 0;
  floorL.forEach((l) => { const z1 = z - l.d; rect(inL, z, inR, z1, l); if (l.kind === "insulation") zig([inL + 30, (z + z1) / 2], [inR - 30, (z + z1) / 2], l.d); z = z1; });
  const fu = uOf(build, "floor");
  note(inL + 500, -floorT / 2, inL + 900, -floorT - 950, [`Gulv: ${constructionOf(build, "floor").navn}`, ...floorL.map(fmt), `U = ${dk(fu.U, 3)} W/m²K${fu.krav ? ` (krav ${dk(fu.krav, 2)})` : ""}`]);

  // Ydervægge med lag (udefra og ind)
  const wallTop = H + 0;
  for (const [c, dir] of [[left, 1], [right, -1]]) {
    let x = dir > 0 ? c.u - c.th / 2 : c.u + c.th / 2;
    const cL = lagI(c, "ext"), cT = thicknessOf(cL); cL.forEach((l) => {
      const t = (l.d / cT) * c.th, x1 = x + dir * t;
      if (l.kind !== "air") rect(x, WZ0, x1, wallTop, l);
      if (l.kind === "membrane") line(x, WZ0, x, wallTop, "#2563eb", 8, "40 25");
      if (l.kind === "insulation") zig([(x + x1) / 2, WZ0 + 40], [(x + x1) / 2, wallTop - 40], t);
      if (c.gap) { // vindue/dør i snittet
        const gx0 = Math.min(x, x1), gw = Math.abs(t);
        P.push(`<rect x="${gx0.toFixed(1)}" y="${Y(c.gap.sill + c.gap.h).toFixed(1)}" width="${gw.toFixed(1)}" height="${c.gap.h}" fill="#fff" stroke="none"/>`);
      }
      x = x1;
    });
    if (c.gap) {
      const cx = c.u, w0 = 90;
      P.push(`<rect x="${(cx - w0 / 2).toFixed(1)}" y="${Y(c.gap.sill + c.gap.h).toFixed(1)}" width="${w0}" height="${c.gap.h}" fill="#dbeafe" stroke="#1d4ed8" stroke-width="8"/>`);
      line(c.u - c.th / 2, c.gap.sill, c.u + c.th / 2, c.gap.sill, "#333", 10); line(c.u - c.th / 2, c.gap.sill + c.gap.h, c.u + c.th / 2, c.gap.sill + c.gap.h, "#333", 10);
    }
    // Murrem
    rect(c.u - 45, wallTop, c.u + 45, wallTop + 95, { kind: "wood" });
  }
  const eu = { ...uOf(build, "ext"), ...(left.vt ? { U: vaegU(m, { vt: left.vt, type: "ext" }) } : {}) };
  note(outL - 20, H * 0.62, outL - 1900, H * 0.95, [`Ydervæg ${dk(totExt)} mm`, ...extL.filter((l) => l.kind !== "air").map(fmt), `U = ${dk(eu.U, 3)} W/m²K (krav ${dk(eu.krav, 2)})`], "start");

  // Indervægge
  for (const c of intCuts) {
    let x = c.u - c.th / 2;
    let iL = lagI(c, "int"); if (c.vende) iL = [...iL].reverse(); const totInt = thicknessOf(iL); iL.forEach((l) => { const t = (l.d / totInt) * c.th, x1 = x + t; rect(x, 0, x1, H, l); x = x1; });
    if (c.gap) P.push(`<rect x="${(c.u - c.th / 2 - 5).toFixed(1)}" y="${Y(c.gap.sill + c.gap.h).toFixed(1)}" width="${c.th + 10}" height="${c.gap.h}" fill="#fff" stroke="#999" stroke-width="5"/>`);
  }

  // Tag
  const ru = uOf(build, "roof");
  let top = H;
  // Sammensat hus (L, T …), hvor snittet går gennem flere dele: tagets profil aflæses langs hele snittet
  const rpl = flat ? null : roofPlan(m), crossed = rpl ? rpl.parts.filter((q) => (s.axis === "x" ? q.x0 - 1 <= s.pos && s.pos <= q.x1 + 1 : q.y0 - 1 <= s.pos && s.pos <= q.y1 + 1)) : [];
  if (rpl && crossed.length >= 2) {
    const rafter = roofL.find((l) => l.rafter) || { d: 195 }, raftD = rafter.d, coverT = roofL.filter((l) => l.vent && !l.rafter).reduce((t, l) => t + l.d, 0);
    const lift = m.build ? wallTop - H : wallTop + 95 - H, eL = outL - oh, eR = outR + oh;
    const zAtW = (u) => { const q = s.axis === "x" ? [s.pos, s.h0 + u] : [s.h0 + u, s.pos], z = roofHeightAt(m, rpl, q[0], q[1]); return z == null ? null : z + lift; };
    const runs = []; let cur = null;
    const kip = crossed.map((q) => (s.axis === "x" ? (q.y0 + q.y1) / 2 : (q.x0 + q.x1) / 2) - s.h0).filter((u) => u > eL && u < eR), U40 = [...new Set([...Array.from({ length: Math.floor((eR + 1 - eL) / 40) + 1 }, (_, i) => eL + i * 40), ...kip])].sort((a, b) => a - b);   // rygningen er altid et punkt, så kippen får sin rigtige højde
    for (const u of U40) { const z = zAtW(Math.min(u, eR)); if (z == null) { cur = null; continue; } if (!cur) runs.push((cur = [])); cur.push([Math.min(u, eR), z]); }
    const slopeK = (r, k) => { const a = r[Math.max(0, k - 1)], b = r[Math.min(r.length - 1, k + 1)]; return b[0] === a[0] ? 0 : (b[1] - a[1]) / (b[0] - a[0]); };
    const band = (r, o0, o1, fill) => { // bånd med lodret tykkelse o/cos (følger hældningen)
      const off = (k, o) => o * Math.sqrt(1 + slopeK(r, k) ** 2);
      poly([...r.map(([u, z], k) => [u, z + off(k, o1)]), ...[...r].reverse().map(([u, z], k2) => { const k = r.length - 1 - k2; return [u, z + off(k, o0)]; })], fill);
    };
    for (const r0 of runs) {
      const r = r0.filter((p, k) => k === 0 || k === r0.length - 1 || Math.abs((r0[k - 1][1] + r0[k + 1][1]) / 2 - p[1]) > 1.5);
      if (r.length < 2) continue;
      band(r, 0, raftD, rc.cold ? "#f8f8f6" : FILL.insulation);
      if (!rc.cold) for (let k = 1; k < r.length; k++) { const [p, q] = [r[k - 1], r[k]]; if (q[0] - p[0] > 700) zig([p[0] + 60, p[1] + raftD / 2], [q[0] - 60, q[1] + raftD / 2], raftD * 0.6); }   // ét stykke pr. tagflade
      band(r, raftD + 2, raftD + 2 + 25, FILL.wood);
      band(r, raftD + coverT - 30, raftD + coverT, FILL.tile);
      top = Math.max(top, ...r.map(([, z]) => z + (raftD + coverT) / Math.cos(pitch)));
      for (const ue of [r[0][0], r.at(-1)[0]]) { const z = r.find((p) => p[0] === ue)[1]; P.push(`<rect x="${(ue - 12).toFixed(0)}" y="${Y(z + raftD + coverT + 20).toFixed(0)}" width="25" height="${(raftD + coverT + 40).toFixed(0)}" fill="#c9a77a" stroke="#333" stroke-width="6"/>`); }
    }
    // Ydervægge, der står under en høj del af taget, er gavle: muren fortsætter op under taget
    for (const c of extCuts) { const z = zAtW(c.u); if (z != null && z - (wallTop + 95) > 400) rect(c.u - c.th / 2, wallTop, c.u + c.th / 2, z, extL[0]); }
    if (rc.cold) {
      const ceil = roofL.filter((l) => l.ceiling); let zz = H;
      for (const l of [...ceil].reverse()) { const z1 = zz + l.d; if (l.kind === "membrane") line(inL, zz, inR, zz, "#2563eb", 8, "40 25"); else { rect(inL, zz, inR, z1, l); if (l.kind === "insulation") zig([inL + 60, (zz + z1) / 2], [inR - 60, (zz + z1) / 2], l.d * 0.8); } zz = z1; }
    }
    const navn = crossed.map((q) => (q.i === 0 ? "hovedhuset" : "fløjen")).join(" og ");
    note((outL + outR) / 2, top - 600, outR - 200, top + 700, [`${rc.navn}`, `Snittet går gennem ${navn} – tagets profil følger hver del`, `Spær ${dk(raftD)} mm`, `U = ${dk(ru.U, 3)} W/m²K (krav ${dk(ru.krav, 2)})`], "end");
  } else if (flat) {
    let zz = wallTop + 95; const ov = (roof.overhang ?? 300) <= 60 ? 0 : Math.min(600, roof.overhang ?? 300);   // uden udhæng går facaden helt op til kapslen
    const ls = [...roofL].reverse(); // nedefra og op
    for (const l of ls) { const z1 = zz + l.d; rect(outL - ov, zz, outR + ov, z1, l); if (l.kind === "insulation") zig([outL - ov + 50, (zz + z1) / 2], [outR + ov - 50, (zz + z1) / 2], l.d); zz = z1; }
    top = zz;
    if (!ov) for (const [x0, x1] of [[outL, outL + (extL[0].d / totExt) * tExt], [outR - (extL[0].d / totExt) * right.th, outR]]) rect(x0, wallTop, x1, top, extL[0]);
    for (const [x, w] of ov ? [[outL - ov - 60, 60], [outR + ov, 60]] : []) P.push(`<rect x="${x.toFixed(0)}" y="${Y(top + 50)}" width="${w}" height="${(top + 50 - wallTop).toFixed(0)}" fill="#c9a77a" stroke="#333" stroke-width="6"/>`);
    if (!ov) for (const x of [outL - 30, outR - 270]) P.push(`<rect class="kapsel" x="${x.toFixed(0)}" y="${Y(top + 50)}" width="300" height="50" fill="#3a3c3e" stroke="#111" stroke-width="6"/>`);
    note(outR - 800, top - 150, outR + 600, top + 900, [`Fladt tag ${dk(thicknessOf(roofL))} mm`, ...roofL.map(fmt), `U = ${dk(ru.U, 3)} W/m²K (krav ${dk(ru.krav, 2)})`]);
  } else if (along) {
    // Snit på langs: spærene skæres over (tværsnit c/c 900), taget ligger vandret i den højde, snittet rammer
    const rafter = roofL.find((l) => l.rafter) || { d: 195 }, raftD = rafter.d, cos = Math.cos(pitch), tan = Math.tan(pitch);
    const coverT = roofL.filter((l) => l.vent && !l.rafter).reduce((t, l) => t + l.d, 0);
    const z0 = wallTop + 95, B0 = solo ? { minX: solo.x0, maxX: solo.x1, minY: solo.y0, maxY: solo.y1 } : bb, perpMin = (s.axis === "x" ? B0.minX : B0.minY) - tExt / 2, perpMax = (s.axis === "x" ? B0.maxX : B0.maxY) + tExt / 2;
    const dist = mono ? s.pos - perpMin : Math.min(s.pos - perpMin, perpMax - s.pos);
    const zr = z0 + Math.max(0, dist) * tan, hR = raftD / cos, hC = coverT / cos, eL = outL - oh, eR = outR + oh;
    const hip = roof.type === "hip";
    const span = hip ? Math.max(0, (zr - z0) / tan) : 0;            // valm: taget falder mod enderne
    const zAtU = (u) => (hip ? Math.min(zr, z0 + Math.max(0, Math.min(u - eL, eR - u) - oh) * tan) : zr);
    const strip = (o0, o1, fill) => {
      const pts = hip ? [eL, outL + span * 0.999, outR - span * 0.999, eR] : [eL, eR];
      const top = pts.map((u) => [u, zAtU(u) + o1]), bot = [...pts].reverse().map((u) => [u, zAtU(u) + o0]);
      poly([...top, ...bot], fill);
    };
    strip(0, hR, rc.cold ? "#f8f8f6" : FILL.insulation);
    if (!rc.cold) zig([hip ? outL + span + 200 : eL + 300, zr + hR / 2], [hip ? outR - span - 200 : eR - 300, zr + hR / 2], hR * 0.85);
    for (let u = outL + 300; u < outR - 200; u += 900) if (zAtU(u) >= zr - 1) rect(u - 22, zr, u + 23, zr + hR, { kind: "wood" });   // spær i tværsnit
    strip(hR, hR + 2, "none");
    strip(hR + 2, hR + 2 + 25 / cos, FILL.wood);
    strip(hR + hC - 30 / cos, hR + hC, FILL.tile);
    if (!hip) {                                                     // gavle: ydervæggen fortsætter op under taget
      for (const [x0, x1] of [[outL, inL], [inR, outR]]) rect(Math.min(x0, x1), wallTop, Math.max(x0, x1), zr, extL[0]);
      for (const ue of [eL, eR]) P.push(`<rect x="${(ue - 12).toFixed(0)}" y="${Y(zr + hR + hC + 20).toFixed(0)}" width="25" height="${(hR + hC + 40).toFixed(0)}" fill="#c9a77a" stroke="#333" stroke-width="6"/>`);
    }
    top = zr + hR + hC;
    if (rc.cold) {
      const ceil = roofL.filter((l) => l.ceiling); let zz = H;
      for (const l of [...ceil].reverse()) { const z1 = zz + l.d; if (l.kind === "membrane") line(inL, zz, inR, zz, "#2563eb", 8, "40 25"); else { rect(inL, zz, inR, z1, l); if (l.kind === "insulation") zig([inL + 60, (zz + z1) / 2], [inR - 60, (zz + z1) / 2], l.d); } zz = z1; }
      note((inL + inR) / 2, H + 150, inR - 300, H - 800, ["Loft (isoleret)", ...ceil.map(fmt), `U = ${dk(ru.U, 3)} W/m²K (krav ${dk(ru.krav, 2)})`], "end");
    }
    note((outL + outR) / 2 + 450, zr + hR / 2, eR, zr + 900, [`${rc.navn}`, `Snit gennem tagfladen i ${dk(zr / 1000, 2)} m højde`, `Spær ${dk(raftD)} mm c/c 900 (skåret over)`, ...roofL.filter((l) => l.vent && !l.rafter).map(fmt)], "start");
  } else {
    const rafter = roofL.find((l) => l.rafter) || { d: 195 }, raftD = rafter.d;
    const coverT = roofL.filter((l) => l.vent && !l.rafter).reduce((s, l) => s + l.d, 0);
    const z0 = wallTop + 95;                          // spærfod på murremmen
    const span = mono ? (outR - outL) : (outR - outL) / 2, tan = Math.tan(pitch), cos = Math.cos(pitch);
    const ridgeU = mono ? outR : (outL + outR) / 2;
    const zAt = (u) => (mono ? z0 + (u - outL) * tan : z0 + (Math.min(u - outL, outR - u)) * tan);
    const ridgeZ = mono ? z0 + span * tan : z0 + span * tan;
    const ex = oh, eL = outL - ex, eR = outR + ex;
    // Spær (bånd med højden raftD vinkelret på taget)
    const band = (u0, u1, off0, off1, fill, side) => {
      const zf = (u) => (side < 0 ? z0 + (u - outL) * tan : z0 + (outR - u) * tan);
      poly([[u0, zf(u0) + off0 / cos], [u1, zf(u1) + off0 / cos], [u1, zf(u1) + off1 / cos], [u0, zf(u0) + off1 / cos]], fill);
    };
    const sides = mono ? [[eL, eR, -1]] : [[eL, ridgeU, -1], [ridgeU, eR, 1]];
    for (const [u0, u1, side] of sides) {
      band(u0, u1, 0, raftD, rc.cold ? FILL.wood : FILL.insulation, side);
      if (!rc.cold) { const zf = (u) => (side < 0 ? z0 + (u - outL) * tan : z0 + (outR - u) * tan); const a = [u0 + 300, zf(u0 + 300) + raftD / 2 / cos], b = [u1 - 300, zf(u1 - 300) + raftD / 2 / cos]; zig(a, b, raftD * 0.9); }
      if (!rc.cold) { const below = roofL.slice(roofL.findIndex((l) => l.rafter) + 1).reduce((t, l) => t + l.d, 0); if (below > 5) band(u0 + 300, u1 - 300, -below, 0, FILL.board, side); }
      band(u0, u1, raftD, raftD + 1, "none", side);                         // undertag
      band(u0, u1, raftD + 1, raftD + 26, FILL.wood, side);                  // lægter (forenklet)
      band(u0, u1, raftD + coverT - 30, raftD + coverT, FILL.tile, side);    // tagsten
      const zf = (u) => (side < 0 ? z0 + (u - outL) * tan : z0 + (outR - u) * tan);
      const ue = side < 0 ? u0 : u1;                                        // sternbræt ved tagfoden
      P.push(`<rect x="${(ue - (side < 0 ? 0 : 25)).toFixed(0)}" y="${Y(zf(ue) + raftD / cos + 20).toFixed(0)}" width="25" height="${(raftD / cos + 40).toFixed(0)}" fill="#c9a77a" stroke="#333" stroke-width="6"/>`);
    }
    if (!mono) P.push(`<rect x="${(ridgeU - 20).toFixed(0)}" y="${Y(ridgeZ + raftD / cos + 60).toFixed(0)}" width="40" height="${(raftD / cos + 60).toFixed(0)}" fill="#c9a77a" stroke="#333" stroke-width="6"/>`);
    top = ridgeZ + (mono ? oh * tan : 0) + (raftD + coverT) / cos;   // ensidigt tag: højeste punkt er udhængets kant
    if (rc.cold) {
      // Loft: gips + forskalling + dampspærre under hanebåndsbjælken; isolering ovenpå
      const ceil = roofL.filter((l) => l.ceiling);
      let zz = H;
      for (const l of [...ceil].reverse()) { // nedefra og op: gips, forskalling, dampspærre, isolering
        const z1 = zz + l.d;
        if (l.kind === "membrane") line(inL, zz, inR, zz, "#2563eb", 8, "40 25");
        else {
          // begræns isoleringen af tagets underside nær tagfoden
          rect(inL, zz, inR, z1, l);
          if (l.kind === "insulation") zig([inL + 60, (zz + z1) / 2], [inR - 60, (zz + z1) / 2], l.d);
        }
        zz = z1;
      }
      // Bindbjælke (spærfod) som træ-bånd i isoleringen
      line(outL, z0, outR, z0, "#8b6b3e", 20);
      note(ridgeU - 200, H + 150, inR - 300, H - 800, ["Loft (isoleret)", ...ceil.map(fmt), `U = ${dk(ru.U, 3)} W/m²K (krav ${dk(ru.krav, 2)})`], "end");
    } else {
      note(ridgeU - span * 0.4, zAt(ridgeU - span * 0.4) + raftD / 2, inR - 200, H - 800, ["Tag (isoleret)", ...roofL.filter((l) => !l.vent || l.kind === "tile").map(fmt)].concat(`U = ${dk(ru.U, 3)} W/m²K (krav ${dk(ru.krav, 2)})`), "end");
    }
    note(ridgeU + span * 0.45 * (mono ? -1 : 1), zAt(ridgeU + span * 0.45 * (mono ? -1 : 1)) + (raftD + coverT) / cos, eL - 200, ridgeZ + 900, [`${rc.navn}`, `Taghældning ${roof.pitch ?? 30}° · udhæng ${dk(oh)} mm`, ...roofL.filter((l) => l.vent || l.rafter).map(fmt)], "start");
  }

  // ---- Tilbygningen (rød signatur): fundament, gulv, ny ydervæg, tag og gennembrydning ----
  if (AX) {
    const { a, far, dirA, fOut, fIn, hOut } = AX, red = "#c2410c";
    const fb = frost(far.u), x0 = Math.min(far.u - far.th / 2, far.u + far.th / 2), x1 = Math.max(far.u - far.th / 2, far.u + far.th / 2);
    rect(x0, WZ0, x1, fb, { kind: "concrete" }); rect(x0 - 120, fb, x1 + 120, fb - 250, { kind: "concrete" });
    if (x1 - x0 >= 280) rect(x0 + 100, WZ0, x1 - 100, -400, { kind: "insulation" });
    let zf = 0; const fa = Math.min(fIn, hOut), fz = Math.max(fIn, hOut);
    floorL.forEach((l) => { const z1 = zf - l.d; rect(fa, zf, fz, z1, l); if (l.kind === "insulation") zig([fa + 30, (zf + z1) / 2], [fz - 30, (zf + z1) / 2], l.d); zf = z1; });
    let x = fOut;
    extL.forEach((l) => {
      const t = (l.d / totExt) * far.th, xb = x - dirA * t;
      if (l.kind !== "air") rect(x, WZ0, xb, wallTop, l);
      if (l.kind === "insulation") zig([(x + xb) / 2, WZ0 + 40], [(x + xb) / 2, wallTop - 40], t);
      if (far.gap) P.push(`<rect x="${Math.min(x, xb).toFixed(1)}" y="${Y(far.gap.sill + far.gap.h).toFixed(1)}" width="${Math.abs(t).toFixed(1)}" height="${far.gap.h}" fill="#fff" stroke="none"/>`);
      x = xb;
    });
    if (far.gap) { P.push(`<rect x="${(far.u - 45).toFixed(1)}" y="${Y(far.gap.sill + far.gap.h).toFixed(1)}" width="90" height="${far.gap.h}" fill="#dbeafe" stroke="#1d4ed8" stroke-width="8"/>`); }
    rect(far.u - 45, wallTop, far.u + 45, wallTop + 95, { kind: "wood" });
    // Tag
    const r = a.roof || { type: "flat" }, oh2 = r.overhang ?? 300, tanA = Math.tan(((r.pitch ?? 15) * Math.PI) / 180), eA = fOut + dirA * oh2, z0a = wallTop + 95;
    const lo = Math.min(eA, hOut), hi = Math.max(eA, hOut);
    let topA = z0a;
    if (r.type === "flat") {
      let zz = z0a; for (const l of [...roofL].reverse()) { const z1 = zz + Math.min(l.d, 260); rect(lo, zz, hi, z1, l.kind === "tile" ? { kind: "board" } : l); if (l.kind === "insulation") zig([lo + 200, (zz + z1) / 2], [hi - 200, (zz + z1) / 2], Math.min(l.d, 260)); zz = z1; }
      topA = zz; P.push(`<rect x="${(dirA < 0 ? lo : hi - 60).toFixed(0)}" y="${Y(topA + 60)}" width="60" height="${(topA + 60 - wallTop).toFixed(0)}" fill="#c9a77a" stroke="#333" stroke-width="6"/>`);
      line(hOut, topA, hOut, topA + 250, "#555", 14); // inddækning mod huset
    } else {
      // ensidigt: højest ved huset; saddeltag med rygning vinkelret på facaden: snittet går langs rygningen
      const run = Math.abs(hOut - eA), raft = 195, cover = 80;
      const zAt = r.type === "mono" ? (u) => z0a + (Math.abs(u - eA)) * tanA : () => z0a + tanA * (a.width / 2);
      const band = (o0, o1, fill) => poly([[eA, zAt(eA) + o0], [hOut, zAt(hOut) + o0], [hOut, zAt(hOut) + o1], [eA, zAt(eA) + o1]], fill);
      band(0, raft, FILL.insulation); zig([eA - dirA * 300, zAt(eA - dirA * 300) + raft / 2], [hOut + dirA * 300, zAt(hOut + dirA * 300) + raft / 2], raft * 0.85);
      band(raft, raft + 25, FILL.wood); band(raft + 25, raft + cover, FILL.tile);
      if (r.type !== "mono") for (const [xa, xb] of [[fOut, fIn]]) rect(Math.min(xa, xb), wallTop, Math.max(xa, xb), zAt(fOut), extL[0]);
      topA = Math.max(zAt(eA), zAt(hOut)) + raft + cover; void run;
    }
    // Gennembrydning i husets facade: ny overligger
    const hw = dirA < 0 ? left : right;
    if (hw?.gap) { rect(hw.u - hw.th / 2, hw.gap.sill + hw.gap.h, hw.u + hw.th / 2, hw.gap.sill + hw.gap.h + 200, { kind: "concrete" }); P.push(`<rect x="${(hw.u - hw.th / 2).toFixed(0)}" y="${Y(hw.gap.sill + hw.gap.h + 200).toFixed(0)}" width="${hw.th}" height="200" fill="none" stroke="${red}" stroke-width="18"/>`); }
    // Rød markering og tekst
    const bx0 = Math.min(eA, hOut) - 80, bx1 = Math.max(eA, hOut) + 80;
    P.push(`<rect x="${bx0.toFixed(0)}" y="${Y(topA + 250).toFixed(0)}" width="${(bx1 - bx0).toFixed(0)}" height="${(topA + 250 + 1500).toFixed(0)}" fill="${red}" fill-opacity=".04" stroke="${red}" stroke-width="16" stroke-dasharray="120 70"/>`,
      `<text x="${((bx0 + bx1) / 2).toFixed(0)}" y="${Y(topA + 420).toFixed(0)}" text-anchor="middle" font-size="170" font-weight="800" fill="${red}">NY TILBYGNING</text>`);
    note((fIn + hOut) / 2, -floorT / 2, (fIn + hOut) / 2, -floorT - 1500, ["Ny tilbygning", `${dk(a.width / 1000, 1)} × ${dk(a.depth / 1000, 1)} m · ${dk((a.width * a.depth) / 1e6, 1)} m²`, "Gulv, ydervæg og fundament som huset", hw?.gap ? "Gennembrydning: ny overligger (statiker)" : "Ny ydervæg mod eksisterende hus", `Tag: ${r.type === "flat" ? "fladt tag, tagpap 2 lag" : r.type === "mono" ? `ensidigt ${r.pitch}°` : `saddeltag ${r.pitch}°`}`], dirA < 0 ? "start" : "end");
    AX.top = topA;
  }

  // Tagetage i brug: gulv, og det plan 1,5 m over gulvet, som arealet måles i
  const iLoft = !!mFull.levels?.tag?.walls?.length, tagE = iBrug(mFull) && !flat ? H + DECK : null; if (tagE != null) { const TT = tagTop(mFull), hz1 = (u) => TT?.z(...(s.axis === "x" ? [s.pos, u + s.h0] : [u + s.h0, s.pos])) ?? -1e6, U = []; for (let u = outL; u <= outR; u += 20) if (hz1(u) >= tagE + 1500) U.push(u); rect(inL, tagE, inR, tagE - 22, { kind: "wood" });
    if (U.length) { const a = U[0], b = U.at(-1), z = tagE + 1500; line(a, z, b, z, "#1f5fa8", 14, "120 60"); for (const u of [a, b]) line(u, z - 90, u, z + 90, "#1f5fa8", 14); P.push(`<text x="${((a + b) / 2).toFixed(0)}" y="${(Y(z) - 50).toFixed(0)}" font-size="${(110 * tq).toFixed(0)}" text-anchor="middle" fill="#1f5fa8">1,5 m over gulv: ${dk((b - a) / 1000, 2)} m</text><text x="${((a + b) / 2).toFixed(0)}" y="${(Y(tagE) - 420).toFixed(0)}" font-size="${(150 * tq).toFixed(0)}" text-anchor="middle" fill="#333">${iLoft ? "" : "Tagetage"}</text>`); }
    // Skillevægge i tagetagen, skåret op til skråvæggen
    if (iLoft) { const HI = hoejdeI(mFull); for (const w of mFull.levels.tag.walls) { const X = s.axis === "x", a = X ? w.x1 : w.y1, e = X ? w.x2 : w.y2; if (Math.abs(a - e) < 5 || Math.min(a, e) > s.pos || Math.max(a, e) < s.pos) continue; const c = X ? w.y1 : w.x1, u = c - s.h0, t = (w.thickness || 100) / 2, z = (q) => Math.max(0, HI(...(X ? [s.pos, c + q] : [c + q, s.pos]))), h = Math.min(z(-t), z(t)); if (h > 100) rect(u - t, tagE, u + t, tagE + h, { kind: "board" }); } } }
  // Koter (højdemærker) og rumhøjde. Ligger to koter tæt, flyttes teksterne fra hinanden med en lille henvisning
  const md0 = (FL.length ? exR : outR) + (flat ? 300 : oh) + 330, md1 = md0 + 380 * Math.max(1, tq * 0.8), kx = Math.max(exR + 900, md1 + 330 * Math.max(1, tq * 0.8)), fk = 120 * tq, fhS = m._stacked && m.floorHeight ? m.floorHeight : 0, nS = fhS ? Math.round((H + DECK) / (fhS + DECK)) : 1;
  const fbZ = frost(exR) - 250, kotes = [[fbZ, "UK fundament"], [gz, "Terræn"], [0, nS > 1 ? "Gulv, stue" : "Gulv"], ...Array.from({ length: nS - 1 }, (_, k) => [(k + 1) * (fhS + DECK), `Gulv, ${k + 1}. sal`]), [H, "Rem"], ...(tagE != null ? [[tagE, "Gulv, tagetage"]] : []), ...(top > H + 200 ? [[top, flat ? "Tag" : along ? "Tag i snittet" : "Kip"]] : [])];
  if (right.gap) kotes.push([right.gap.sill + right.gap.h, "OK åbning"], ...(right.gap.sill > 50 ? [[right.gap.sill, "UK åbning"]] : []));
  { const S = kotes.map(([kz, label]) => ({ kz, label, y: kz })).sort((a, b) => a.kz - b.kz), afst = fk * 1.35; for (let r = 0; r < 80; r++) { let ok = true; for (let i = 1; i < S.length; i++) { const f = (afst - (S[i].y - S[i - 1].y)) / 2; if (f > 0.5) { S[i].y += f; S[i - 1].y -= f; ok = false; } } if (ok) break; }
    for (const { kz, label, y } of S) { const yy = Y(kz), sz = 58 * tq, gulv = /^Gulv/.test(label), x1 = kx + 160 * tq, x2 = x1 + (label.length + 8) * fk * 0.55;
      P.push(`<path d="M${(kx - sz).toFixed(0)} ${(yy - sz * 1.5).toFixed(0)} L${(kx + sz).toFixed(0)} ${(yy - sz * 1.5).toFixed(0)} L${kx.toFixed(0)} ${yy} Z" fill="${gulv ? "#111" : "#fff"}" stroke="#111" stroke-width="8"/>`,
        `<polyline points="${(kx - 160 * tq).toFixed(0)},${yy} ${(kx + sz).toFixed(0)},${yy} ${x1.toFixed(0)},${Y(y).toFixed(0)} ${x2.toFixed(0)},${Y(y).toFixed(0)}" fill="none" stroke="#111" stroke-width="6"/>`,
        `<text x="${(x1 + 20).toFixed(0)}" y="${(Y(y) - fk * 0.22).toFixed(0)}" font-size="${fk.toFixed(0)}" fill="#111">${Math.abs(kz) < 0.5 ? "±" : kz > 0 ? "+" : "−"}${dk(Math.abs(kz) / 1000, 3)} ${label}</text>`); } }
  const roomMid = intCuts.length ? (() => { const xs = [inL, ...intCuts.map((c) => c.u).sort((a, b) => a - b), inR]; let best = [inL, inL]; for (let i = 1; i < xs.length; i++) if (xs[i] - xs[i - 1] > best[1] - best[0]) best = [xs[i - 1], xs[i]]; return (best[0] + best[1]) / 2; })() : (inL + inR) / 2;
  if (m._stacked && m.floorHeight) {
    // Flere etager: etagedæk tegnes mellem planerne, og hver etage får sin egen rumhøjde og kote
    const fh = m.floorHeight, nF = Math.round((H + DECK) / (fh + DECK));
    for (let k = 0; k < nF; k++) {
      const z0 = k * (fh + DECK);
      P.push(`<text x="${roomMid.toFixed(0)}" y="${Y(z0 + fh / 2).toFixed(0)}" font-size="${(130 * tq).toFixed(0)}" fill="#555" text-anchor="middle" paint-order="stroke" stroke="#fff" stroke-width="60" stroke-linejoin="round">${k ? k + ". sal" : "Stue"} · rumhøjde ${dk(fh / 1000, 2)} m</text>`);
      if (k) P.push(`<rect x="${inL.toFixed(0)}" y="${Y(z0).toFixed(0)}" width="${(inR - inL).toFixed(0)}" height="${DECK}" fill="#d8cfbd" stroke="#111" stroke-width="10"/>`,
        `<text x="${(inL + 250).toFixed(0)}" y="${(Y(z0) + DECK - 80).toFixed(0)}" font-size="120" fill="#111">Etagedæk ${DECK} mm</text>`);
    }
  } else
  P.push(`<text x="${roomMid.toFixed(0)}" y="${Y(H / 2).toFixed(0)}" font-size="${(130 * tq).toFixed(0)}" fill="#555" text-anchor="middle" paint-order="stroke" stroke="#fff" stroke-width="60" stroke-linejoin="round">Rumhøjde ${dk(H / 1000, 2)} m</text>`);

  for (const r of rum || []) P.push(`<text x="${r.u.toFixed(0)}" y="${Y(r.z).toFixed(0)}" font-size="${(130 * tq).toFixed(0)}" font-weight="700" fill="#333" text-anchor="middle">${esc(r.navn)}</text>`);
  // Udestuen ved siden af huset: gulv, glasvæg og let fladt tag i ét plan (omrids – ikke lagdelt)
  if (UD) {
    const u0 = UD.a - s.h0, u1 = UD.z - s.h0, mid = (u0 + u1) / 2, right_ = mid > (outL + outR) / 2, ind = right_ ? outR : outL, ud = right_ ? Math.max(u1, outR + 600) + 150 : Math.min(u0, outL - 600) - 150, x0 = Math.min(ind, ud), x1 = Math.max(ind, ud), g = right_ ? x1 - 150 : x0;
    P.push(`<g class="snit-udestue"><rect x="${x0.toFixed(0)}" y="${Y(0)}" width="${(x1 - x0).toFixed(0)}" height="250" fill="#d9d9d6" stroke="#111" stroke-width="10"/>`,
      `<rect x="${g.toFixed(0)}" y="${Y(UD.h).toFixed(0)}" width="150" height="${UD.h}" fill="${UD.gar ? "#d9d4c8" : "#cfe8f5"}" stroke="${UD.gar ? "#111" : "#0a6f93"}" stroke-width="12"/>`,
      `<rect x="${(x0 - (right_ ? 0 : 200)).toFixed(0)}" y="${Y(UD.h + 220).toFixed(0)}" width="${(x1 - x0 + 200).toFixed(0)}" height="220" fill="#e9e4d8" stroke="#111" stroke-width="12"/>`,
      `<text x="${((x0 + x1) / 2).toFixed(0)}" y="${Y(UD.h / 2).toFixed(0)}" font-size="150" fill="#0a6f93" text-anchor="middle">${esc(UD.navn)}</text><text x="${((x0 + x1) / 2).toFixed(0)}" y="${(Y(UD.h / 2) + 200).toFixed(0)}" font-size="110" fill="#555" text-anchor="middle">${UD.gar ? "" : "let, glas · "}ét plan · ${dk((x1 - x0) / 1000, 2)} m</text></g>`);
  }
  // Lave fløje: gulv, ydervæg og fløjens eget tag i ét plan (omrids – ikke lagdelt)
  for (const f of FL) {
    const u0 = f.a - s.h0, u1 = f.z - s.h0, hoejre = (u0 + u1) / 2 > (outL + outR) / 2, th = left.th, ind = hoejre ? outR : outL, ud = hoejre ? u1 + th / 2 : u0 - th / 2, x0 = Math.min(ind, ud), x1 = Math.max(ind, ud), g = hoejre ? x1 - th : x0, T = f.tag.map(([u, z]) => [u - s.h0, z]).filter(([u]) => (hoejre ? u >= outR - 1 : u <= outL + 1));
    P.push(`<g class="snit-floej"><rect x="${x0.toFixed(0)}" y="${Y(0)}" width="${(x1 - x0).toFixed(0)}" height="${floorT.toFixed(0)}" fill="#d9d9d6" stroke="#111" stroke-width="10"/><rect x="${g.toFixed(0)}" y="${Y(f.h).toFixed(0)}" width="${th.toFixed(0)}" height="${(f.h + 900).toFixed(0)}" fill="#d9d4c8" stroke="#111" stroke-width="12"/>`,
      T.length > 1 ? `<polygon points="${[...T, ...[...T].reverse().map(([u, z]) => [u, z + f.tyk])].map(([u, z]) => `${u.toFixed(0)},${Y(z).toFixed(0)}`).join(" ")}" fill="#e9e4d8" stroke="#111" stroke-width="12"/>` : "", `<line x1="${x0.toFixed(0)}" y1="${Y(f.h)}" x2="${x1.toFixed(0)}" y2="${Y(f.h)}" stroke="#111" stroke-width="10"/>`,
      `<text x="${((x0 + x1) / 2).toFixed(0)}" y="${Y(f.h / 2).toFixed(0)}" font-size="150" fill="#333" text-anchor="middle">Fløj i ét plan</text><text x="${((x0 + x1) / 2).toFixed(0)}" y="${(Y(f.h / 2) + 200).toFixed(0)}" font-size="110" fill="#555" text-anchor="middle">${dk((x1 - x0) / 1000, 2)} m · uden lag</text></g>`);
  }
  // Mål: rumhøjde, isolering, kip
  const dims = [];
  const vdim = (x, z0, z1, txt) => { dims.push(`<line x1="${x}" y1="${Y(z0)}" x2="${x}" y2="${Y(z1)}" stroke="#555" stroke-width="8"/><line x1="${x - 60}" y1="${Y(z0) + 60}" x2="${x + 60}" y2="${Y(z0) - 60}" stroke="#555" stroke-width="10"/><line x1="${x - 60}" y1="${Y(z1) + 60}" x2="${x + 60}" y2="${Y(z1) - 60}" stroke="#555" stroke-width="10"/><text x="${x - 90}" y="${Y((z0 + z1) / 2)}" font-size="${(130 * tq).toFixed(0)}" fill="#333" text-anchor="middle" transform="rotate(-90 ${x - 90} ${Y((z0 + z1) / 2)})">${txt}</text>`); };
  vdim(md0, 0, H, `${dk(H)}`);
  if (top > H + 200) { vdim(md0, H, top, `${dk(top - H)}`); } vdim(md1, gz, top, `${dk(top - gz)}`);   // yderst: fra terræn til højeste punkt
  const hdim = (x0, x1, zz, txt) => dims.push(`<line x1="${x0}" y1="${Y(zz)}" x2="${x1}" y2="${Y(zz)}" stroke="#555" stroke-width="8"/><line x1="${x0 - 50}" y1="${Y(zz) + 50}" x2="${x0 + 50}" y2="${Y(zz) - 50}" stroke="#555" stroke-width="10"/><line x1="${x1 - 50}" y1="${Y(zz) + 50}" x2="${x1 + 50}" y2="${Y(zz) - 50}" stroke="#555" stroke-width="10"/><text x="${(x0 + x1) / 2}" y="${Y(zz) - 50}" font-size="${(130 * tq).toFixed(0)}" fill="#333" text-anchor="middle">${txt}</text>`);
  hdim(outL, outR, hz, `${dk(outR - outL)}`);
  if (AX) { const p0 = Math.min(AX.fOut, AX.hOut), p1 = Math.max(AX.fOut, AX.hOut); hdim(p0, p1, hz, `${dk(p1 - p0)}`); }
  const ins = extL.find((l) => l.ins);
  if (ins) { const t = (ins.d / totExt) * tExt, x0 = outL + (extL.slice(0, extL.indexOf(ins)).reduce((s, l) => s + l.d, 0) / totExt) * tExt; hdim(x0, x0 + t, H - 350, `${dk(ins.d)}`); }

  // Henvisninger: tekster i en kolonne til venstre (væg, fundament, gulv) og til højre (tag, loft), uden overlap
  const fs = 135 * tq, lh = 175 * tq, erV = (l) => l.anchor === "start" && !/Tag|Loft|Saddeltag|Fladt|tag/.test(l.lines[0]), brede = (v) => Math.max(1800, ...labels.filter((l) => erV(l) === v).flatMap((l) => l.lines.map((t, i) => t.length * fs * (i ? 0.53 : 0.58)))) + 200, colW = brede(true), colL = exL - 300 - colW - (UG ? 2600 : 0), colR = kx + 160 * tq + 22 * fk * 0.55 + 250;
  const place = (list, x, anchor) => {
    list.sort((a, b) => b.tz - a.tz);
    let nextTop = Infinity;
    return list.map((l) => {
      const h = l.lines.length * lh + 120 * tq;
      let topZ = Math.min(l.tz + h / 2, nextTop);
      nextTop = topZ - h;
      return { ...l, tx: x, anchor, topZ };
    });
  };
  const leftL = place(labels.filter(erV), colL, "start");
  const rightL = place(labels.filter((l) => !leftL.some((k) => k.lines === l.lines)), colR, "start");
  const placed = [...leftL, ...rightL];
  const lab = placed.map((l) => {
    const ty = Y(l.topZ) + fs, anchorX = l.tx === colL ? colL + colW - 100 : colR - 60, anchorY = ty - fs * 0.4;
    return `<polyline points="${l.x.toFixed(0)},${Y(l.z).toFixed(0)} ${anchorX.toFixed(0)},${anchorY.toFixed(0)}" fill="none" stroke="#111" stroke-width="6"/><circle cx="${l.x.toFixed(0)}" cy="${Y(l.z).toFixed(0)}" r="24" fill="#111"/>` +
      `<text x="${l.tx.toFixed(0)}" y="${ty.toFixed(0)}" font-size="${fs}" fill="#111">${l.lines.map((t, i) => `<tspan x="${l.tx.toFixed(0)}" dy="${i ? lh : 0}" ${i === 0 ? 'font-weight="700"' : ""}>${t}</tspan>`).join("")}</text>`;
  }).join("");
  const lowZ = Math.min(-1800, ...placed.map((l) => l.topZ - l.lines.length * lh - 200)), highZ = Math.max(top + (ark ? 500 : 1300), ...placed.map((l) => l.topZ + 300));

  // Detaljehenvisninger: (1) fundament/sokkel og (2) tagfod – på den side uden tilbygning
  const dSide = AX && AX.dirA < 0 ? 1 : -1, fx = dSide < 0 ? outL : outR, eaveX = flat ? fx : fx + dSide * oh;
  const D1 = { cx: fx + dSide * -150, cz: -450, r: 1150 }, D2 = { cx: (fx + eaveX) / 2, cz: H + 250, r: 1150 };
  const callout = (d, n) => `<circle cx="${d.cx.toFixed(0)}" cy="${Y(d.cz).toFixed(0)}" r="${d.r}" fill="none" stroke="#0e7490" stroke-width="12" stroke-dasharray="60 40"/>`
    + `<line x1="${(d.cx + dSide * d.r * 0.7).toFixed(0)}" y1="${Y(d.cz + d.r * 0.7).toFixed(0)}" x2="${(d.cx + dSide * d.r * 1.15).toFixed(0)}" y2="${Y(d.cz + d.r * 1.15).toFixed(0)}" stroke="#0e7490" stroke-width="10"/>`
    + `<circle cx="${(d.cx + dSide * d.r * 1.3).toFixed(0)}" cy="${Y(d.cz + d.r * 1.3).toFixed(0)}" r="${henvis?.[n] ? 230 : 190}" fill="#fff" stroke="#0e7490" stroke-width="14"/><text x="${(d.cx + dSide * d.r * 1.3).toFixed(0)}" y="${(Y(d.cz + d.r * 1.3) + (henvis?.[n] ? 45 : 60)).toFixed(0)}" text-anchor="middle" font-size="${henvis?.[n] ? 140 : 170}" font-weight="800" fill="#0e7490">${henvis?.[n] || n}</text>`;
  if (detail) {
    // Detalje 1:20 – udsnit af snittet med lagliste
    const d = detail === 2 ? D2 : D1, half = 1500, vx0 = d.cx - half, vx1 = d.cx + half, vz0 = d.cz - half, vz1 = d.cz + half;
    const lst = detail === 2 ? (flat ? roofL : roofL.filter((l) => l.vent || l.rafter || l.kind === "tile")).concat(extL.filter((l) => l.kind !== "air")) : extL.filter((l) => l.kind !== "air").concat(floorL);
    const head = detail === 2 ? (flat ? "Detalje 2 · Tagkant (fladt tag)" : "Detalje 2 · Tagfod og murrem") : "Detalje 1 · Fundament, sokkel og terrændæk";
    const panelX = vx1 + 150, panelW = 2900, lines2 = [...lst.map(fmt), detail === 1 ? "Stribefundament og sokkelblokke med isoleringskerne" : `Udhæng ${dk(oh)} mm · ${rc.cold ? "ventileret tagrum" : flat ? "fladt tag" : "isoleret tag"}`].map((t) => t);
    const txt = lines2.map((t, i) => `<text x="${panelX + 120}" y="${(Y(vz1) + 520 + i * 150).toFixed(0)}" font-size="98" fill="#222">${i + 1}. ${t}</text>`).join("");
    const box = `<rect x="${vx0}" y="${Y(vz1)}" width="${vx1 - vx0}" height="${vz1 - vz0}" fill="none" stroke="#0e7490" stroke-width="14"/>`;
    return `<svg xmlns="http://www.w3.org/2000/svg" class="cad-detail" viewBox="${(vx0 - 100).toFixed(0)} ${(Y(vz1) - 420).toFixed(0)} ${(vx1 - vx0 + panelW + 400).toFixed(0)} ${(vz1 - vz0 + 620).toFixed(0)}" font-family="system-ui,-apple-system,Segoe UI,Helvetica,Arial,sans-serif" role="img" aria-label="${esc(head)}">
    <defs>${defs.join("")}<clipPath id="${id}clip"><rect x="${vx0}" y="${Y(vz1)}" width="${vx1 - vx0}" height="${vz1 - vz0}"/></clipPath></defs>
    <rect x="${vx0 - 100}" y="${Y(vz1) - 420}" width="${vx1 - vx0 + panelW + 400}" height="${vz1 - vz0 + 620}" fill="#fff"/>
    <g clip-path="url(#${id}clip)">${P.join("")}</g>${box}
    <text x="${vx0}" y="${Y(vz1) - 160}" font-size="130" font-weight="700" fill="#111">${esc(head)}</text><text x="${panelX}" y="${Y(vz1) - 160}" font-size="110" fill="#555">Mål 1:20 · fra ${esc(title)}</text>
    <rect x="${panelX}" y="${Y(vz1)}" width="${panelW}" height="${vz1 - vz0}" fill="#f8fafc" stroke="#cbd5e1" stroke-width="8"/><text x="${panelX + 120}" y="${Y(vz1) + 280}" font-size="125" font-weight="700" fill="#111">Opbygning (udefra og ind)</text>${txt}</svg>`;
  }
  P.push(callout(D1, 1), callout(D2, 2));
  const minX = colL - 200, maxX = colR + brede(false), minZ = lowZ, maxZ = highZ;
  return `<svg xmlns="http://www.w3.org/2000/svg" class="cad-detail" viewBox="${minX.toFixed(0)} ${(-maxZ).toFixed(0)} ${(maxX - minX).toFixed(0)} ${(maxZ - minZ).toFixed(0)}" font-family="system-ui,-apple-system,Segoe UI,Helvetica,Arial,sans-serif" role="img" aria-label="${esc(title)}">
    <defs>${defs.join("")}</defs><rect x="${minX}" y="${-maxZ}" width="${maxX - minX}" height="${maxZ - minZ}" fill="#fff"/>
    ${P.join("")}${dims.join("")}${lab}
    ${ark ? "" : `<text x="${minX + 200}" y="${-maxZ + 300}" font-size="220" font-weight="700" fill="#111">${esc(title)}</text>
    <text x="${minX + 200}" y="${-maxZ + 500}" font-size="130" fill="#555">Mål i mm · vejledende opbygning – dimensionér konstruktion og fugt efter gældende regler</text>`}</svg>`;
}

// ---------------- Mængder og pris ----------------
/** Vejledende enhedspriser (DKK ekskl. moms, materialer, 2026). Kan rettes af brugeren (m.prices). */
export const PRICES = {
  mursten: 9, moertel_m2: 45, mineraluld_m3: 650, eps_m3: 900, letbeton_m2: 320, gips_m2: 55, traeskelet_lbm: 32, vindspaer_m2: 75,
  dampspaerre_m2: 12, traebeklaedning_m2: 260, puds_m2: 180, tagsten_stk: 14, laegte_lbm: 9, undertag_m2: 38, spaer_stk: 420,
  tagpap_m2: 210, beton_m3: 1900, kapillar_m3: 420, traegulv_m2: 420, vindue_m2: 4200, doer_stk: 9500, fundament_lbm: 1150,
};
const PNAME = {
  mursten: ["Mursten (formur)", "stk"], moertel_m2: ["Mørtel og murbinder", "m²"], mineraluld_m3: ["Mineraluld", "m³"], eps_m3: ["EPS-isolering", "m³"],
  letbeton_m2: ["Letbeton/bagmur", "m²"], gips_m2: ["Gipsplader", "m²"], traeskelet_lbm: ["Skelet/stolper 45×95–195", "lbm"], vindspaer_m2: ["Vindspærreplade", "m²"],
  dampspaerre_m2: ["Dampspærre", "m²"], traebeklaedning_m2: ["Træbeklædning", "m²"], puds_m2: ["Puds/facadesystem", "m²"], tagsten_stk: ["Tagsten", "stk"],
  laegte_lbm: ["Lægter og afstandslister", "lbm"], undertag_m2: ["Undertag", "m²"], spaer_stk: ["Spær (fabriksspær)", "stk"], tagpap_m2: ["Tagpap 2 lag", "m²"],
  beton_m3: ["Beton (gulv)", "m³"], kapillar_m3: ["Kapillarbrydende lag", "m³"], traegulv_m2: ["Trægulv", "m²"], vindue_m2: ["Vinduer", "m²"], doer_stk: ["Døre", "stk"],
  fundament_lbm: ["Fundament og sokkel", "lbm"],
};

/**
 * Materialeudtræk ud fra geometri og konstruktion: mængder (inkl. 5–10 % spild), enhedspris og beløb.
 * q = estimate(m) fra cad.js. Returnerer { rows: [{ key, post, mængde, enhed, pris, beløb }], total }.
 */
export function takeoff(m, q, prices = {}) {
  const P = { ...PRICES, ...(m.prices || {}), ...prices }, b = { ...DEFAULT_BUILD, ...(m.build || {}) };
  const rows = [], add = (key, qty, waste = 1.07) => { if (!(qty > 0)) return; const mq = PNAME[key][1] === "stk" ? Math.ceil(qty * waste) : Math.ceil(qty * waste * 10) / 10; rows.push({ key, post: PNAME[key][0], mængde: mq, enhed: PNAME[key][1], pris: P[key], beløb: Math.round(mq * P[key]) }); };
  const F = typedeFlader(m), ext = q.extWallArea * (1 - F.ext), int = q.intWallArea * (1 - F.int), foot = q.footprintArea, roofA = q.roofArea;
  const L = (part) => layersOf(b, part), ins = (part) => (L(part).find((l) => l.ins)?.d || 0) / 1000;
  // Ydervæg
  if (b.ext === "hulmur") { add("mursten", ext * 72, 1.05); add("moertel_m2", ext); add("mineraluld_m3", ext * ins("ext")); add("letbeton_m2", ext); }
  else if (b.ext === "traeskelet") { add("traebeklaedning_m2", ext); add("vindspaer_m2", ext); add("traeskelet_lbm", ext / 0.6 * 1.25); add("mineraluld_m3", ext * (ins("ext") + 0.045)); add("dampspaerre_m2", ext); add("gips_m2", ext * 2); }
  else { add("puds_m2", ext); add("eps_m3", ext * ins("ext")); add("letbeton_m2", ext); }
  // Vægge med egen type: materialerne regnes lag for lag
  for (const p of ["ext", "int"]) { const L2 = F.typer.filter((x) => x.del === p), sum = L2.reduce((s, x) => s + x.areal, 0), mål = (p === "ext" ? q.extWallArea : q.intWallArea) * F[p]; for (const x of L2) for (const r of typeMaterialer(x.t)) { const key = "vt_" + r.mat, mq = Math.ceil(((r.maengde * x.areal * mål) / Math.max(0.01, sum)) * 1.07 * 10) / 10, pris = Math.round(P[key] ?? r.pris); if (mq > 0) rows.push({ key, post: r.navn, mængde: mq, enhed: r.enhed, pris, beløb: Math.round(mq * pris) }); } }
  add("fundament_lbm", q.perimeter, 1.0);
  // Indervægge
  add("gips_m2", int * 2); add("traeskelet_lbm", int / 0.6 * 1.25); add("mineraluld_m3", int * 0.07);
  // Tag og loft
  if (b.roof === "fladt") { add("tagpap_m2", roofA); add("eps_m3", roofA * ins("roof")); add("dampspaerre_m2", foot); add("gips_m2", foot); }
  else {
    add("tagsten_stk", roofA * 10.5, 1.05); add("laegte_lbm", roofA / 0.33); add("undertag_m2", roofA);
    const bb = bounds(m), along = Math.max(bb.w, bb.d) / 1000; add("spaer_stk", Math.ceil(along / 0.9) + 1, 1.0);
    add("mineraluld_m3", (b.roof === "koldtloft" ? foot : roofA) * ins("roof")); add("dampspaerre_m2", b.roof === "koldtloft" ? foot : roofA); add("gips_m2", b.roof === "koldtloft" ? foot : roofA);
  }
  // Gulv
  if (b.floor === "terraen") { add("beton_m3", foot * 0.1); add("eps_m3", foot * ins("floor")); add("kapillar_m3", foot * 0.15, 1.0); }
  else add("mineraluld_m3", foot * ins("floor"));
  add("traegulv_m2", foot * 0.9);
  // Vinduer og døre
  add("vindue_m2", q.windowArea, 1.0); add("doer_stk", q.doors, 1.0);
  // Saml ens poster
  const merged = [];
  for (const r of rows) { const e = merged.find((x) => x.key === r.key); if (e) { e.mængde = Math.round((e.mængde + r.mængde) * 10) / 10; e.beløb += r.beløb; } else merged.push({ ...r }); }
  return { rows: merged, total: merged.reduce((s, r) => s + r.beløb, 0) };
}
