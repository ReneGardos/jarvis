import { gering, trekanter } from "./fri-form.js";
import { detaljeDXF } from "./detalje.js";
import { tagTop, roofPlan, buildRoof, roofHeightAt, REM, roofOH, roofModels, slabRects } from "./roof3d.js";
import { roofThickness } from "./cad-build.js";
// CAD-motor: parametrisk bygningsmodel → præcis geometri → DXF (2D + 3D), IFC4 og OBJ.
// Alle mål i millimeter. Akseparallelle vægge (vandret/lodret), som dækker langt de fleste boligplaner.
// Rene funktioner uden afhængigheder, så geometrien kan testes eksakt (node --test).

export const r3 = (v) => Math.round(v * 1000) / 1000; // afrund til µm, undgå flydende-komma-støj

// ---------------- Modelhjælp ----------------
/** Normaliser en væg: returnér retning, længde og enhedsvektorer. */
export function wallGeom(w) {
  const dx = w.x2 - w.x1, dy = w.y2 - w.y1;
  const len = Math.hypot(dx, dy);
  if (len < 1) throw new Error("Væg har længde 0");
  const ux = dx / len, uy = dy / len;      // langs væggen
  const nx = -uy, ny = ux;                   // på tværs (venstre)
  return { len, ux, uy, nx, ny, dx, dy };
}

/** Punkt på vægcenterlinjen i afstand d fra start. */
export function along(w, d, g = wallGeom(w)) { return [w.x1 + g.ux * d, w.y1 + g.uy * d]; }

/** Giver et validerings-resultat: fejl og advarsler om modellen. */
export function validateModel(m) {
  const errors = [], warnings = [];
  if (!m.walls?.length) errors.push("Modellen har ingen vægge.");
  (m.walls || []).forEach((w, i) => {
    try {
      const g = wallGeom(w);
      const axis = Math.abs(g.ux) > 0.999 ? "x" : Math.abs(g.uy) > 0.999 ? "y" : null;
      void axis;   // skrå vægge regnes i fri-form.js
      for (const o of w.openings || []) {
        if (o.pos - o.width / 2 < -1 || o.pos + o.width / 2 > g.len + 1)
          errors.push(`Åbning i væg ${i + 1} ligger uden for væggen (pos ${o.pos}, bredde ${o.width}, væglængde ${Math.round(g.len)}).`);
        if ((o.sill || 0) + o.height > m.wallHeight + 1)
          warnings.push(`Åbning i væg ${i + 1} er højere end væggen.`);
      }
    } catch (e) { errors.push(`Væg ${i + 1}: ${e.message}`); }
  });
  return { ok: errors.length === 0, errors, warnings };
}

/** Bygningens bruttoareal (konveks/rektangulær bounding af ydervægge). */
export function bounds(m) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const w of m.walls) for (const [x, y] of [[w.x1, w.y1], [w.x2, w.y2]]) {
    minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
  }
  return { minX, minY, maxX, maxY, w: maxX - minX, d: maxY - minY };
}

/** Fælles model-skema til AI (tegn med ord, foto→CAD, ret med ord, projekt-orkestrering). */
export const SCHEMA = `Du laver bygningsmodeller til CAD. Svar KUN med JSON i dette skema (mål i millimeter, akseparallelle vægge):
{"wallHeight":2600,"walls":[{"x1":0,"y1":0,"x2":10000,"y2":0,"thickness":300,"type":"ext","openings":[{"pos":5000,"width":1000,"height":2100,"sill":0,"type":"door"}]}],"roof":{"type":"gable","pitch":35,"overhang":500},"slab":true,"labels":[{"x":2000,"y":2500,"text":"Stue"}]}
Regler: ydervægge type "ext" (tykkelse 300), indervægge "int" (108). Åbninger: "pos" = afstand i mm fra vægstart til midten, "sill" = brystningshøjde (0 for døre, 900 for vinduer). Tag: "type" kan være "gable" (gavltag), "hip" (valmtag), "mono" (ensidet/pulttag, fx carport/skur) eller "flat" (fladt). Luk ydervæggene i en sammenhængende ring. Placer labels midt i rummene. Brug kun tal uden enheder.`;

/** Deterministisk materiale-/mængdeberegning (ikke overladt til sprogmodellen). Alle arealer i m², volumen i m³. */
// Flere etager: modellen tegnes som ét plan (stueplanet), og "floors" stabler den. Ydervæggene får fuld højde,
// vinduerne gentages på hver etage (døre bliver til vinduer ovenpå), og et etagedæk på DECK mm lægges imellem.
export const DECK = 300;
// Åbninger samlet i lodrette søjler (samme plads på væggen, forskellig højde), så væggen kan deles rigtigt rundt om vinduer over hinanden
export function openingColumns(openings, len = Infinity) {
  const cols = [];
  for (const o of [...(openings || [])].sort((p, q) => p.pos - q.pos || (p.sill || 0) - (q.sill || 0))) {
    const a = Math.max(0, o.pos - o.width / 2), b = Math.min(len, o.pos + o.width / 2); if (b <= a) continue;
    const gap = { z0: o.sill || 0, z1: (o.sill || 0) + o.height, o }, last = cols[cols.length - 1];
    if (last && a < last.b - 1) { last.a = Math.min(last.a, a); last.b = Math.max(last.b, b); last.gaps.push(gap); } else cols.push({ a, b, gaps: [gap] });
  }
  for (const c of cols) c.gaps.sort((p, q) => p.z0 - q.z0);
  // Vinduer, der kun delvist står over hinanden, deles i strimler. Ellers forsvinder væggen ved siden af det smalle eller forskudte vindue
  return cols.flatMap((c) => {
    const kant = (g) => [Math.max(0, g.o.pos - g.o.width / 2), Math.min(len, g.o.pos + g.o.width / 2)], ks = [...new Set(c.gaps.flatMap(kant).map((v) => Math.round(v * 10) / 10))].sort((p, q) => p - q); if (ks.length <= 2) return [c];
    return ks.slice(1).map((b, i) => ({ a: ks[i], b, gaps: c.gaps.filter((g) => { const [p, q] = kant(g); return p < b - 0.2 && q > ks[i] + 0.2; }) })).filter((s) => s.gaps.length && s.b - s.a > 0.5);
  });
}
export function floorsOf(m) { return Math.max(1, Math.min(3, Math.round(m?.floors || 1))); }
// Standard for en øvre etage: stueplanets vinduer gentaget, døre bliver til vinduer (mål regnes fra etagens eget gulv)
export function upperOpenings(o) {
  const door = o.type === "door";
  return { ...o, type: door ? "window" : o.type, style: door ? undefined : o.style, height: door ? Math.min(1300, o.height) : o.height, sill: door ? 900 : o.sill || 0 };
}
/** Udestuer/lette tilbygninger (roofParts med tilbyg) er altid i ét plan, også når huset har flere etager. */
export function annexRects(m) { return (m?.roofParts || []).filter((r) => r.tilbyg && r.x1 > r.x0 && r.y1 > r.y0); }
const inRect = (r, x, y, pad) => x > r.x0 - pad && x < r.x1 + pad && y > r.y0 - pad && y < r.y1 + pad;
/** Hører ydervæggen til en udestue? (dens midte ligger på udestuens kant) */
export function isAnnexWall(m, w, rects = annexRects(m)) { const x = (w.x1 + w.x2) / 2, y = (w.y1 + w.y2) / 2; return w.type !== "int" && rects.some((r) => (r.floej ? paaKant(r, w, x, y) : inRect(r, x, y, 450))); }
// En fløjs vægge ligger præcis på fløjens kant. Husets egne vægge i forlængelse af fløjen hører ikke med
const paaKant = (r, w, x, y) => (Math.abs(w.x1 - w.x2) < 5 ? (Math.abs(x - r.x0) < 30 || Math.abs(x - r.x1) < 30) && y > r.y0 + 10 && y < r.y1 - 10 : (Math.abs(y - r.y0) < 30 || Math.abs(y - r.y1) < 30) && x > r.x0 + 10 && x < r.x1 - 10);
/**
 * Hvor udestuen støder op til huset, mangler husets øvre etager en ydervæg (i stueplan er der en indervæg eller åbent).
 * Returnerer vægstykker langs de kanter af udestuen, der ikke har en ydervæg: [{ x1, y1, x2, y2 }].
 */
export function annexSeams(m, rects = annexRects(m)) {
  const out = [], ext = (m?.walls || []).filter((w) => w.type !== "int"), ints = (m?.walls || []).filter((w) => w.type === "int");
  const along = (ws, v, k, a, z, tol) => ws.filter((w) => (v ? Math.abs(w.x1 - w.x2) < 5 && Math.abs(w.x1 - k) <= tol : Math.abs(w.y1 - w.y2) < 5 && Math.abs(w.y1 - k) <= tol) && Math.min(Math.max(v ? w.y1 : w.x1, v ? w.y2 : w.x2), z) - Math.max(Math.min(v ? w.y1 : w.x1, v ? w.y2 : w.x2), a) > (z - a) * 0.5);
  for (const r of rects) for (const [v, k, a, z] of [[false, r.y0, r.x0, r.x1], [false, r.y1, r.x0, r.x1], [true, r.x0, r.y0, r.y1], [true, r.x1, r.y0, r.y1]]) {
    const tol = r.floej ? 30 : 500; if (along(ext, v, k, a, z, tol).length) continue;                      // fri kant: udestuens egen (lave) ydervæg
    const iw = along(ints, v, k, a, z, tol)[0], kk = iw ? (v ? iw.x1 : iw.y1) : k, pad = (ext.find((w) => !isAnnexWall(m, w, rects))?.thickness || 300) / 2;   // læg væggen oven på indervæggen, hvis der er en
    out.push(v ? { x1: kk, y1: a - pad, x2: kk, y2: z + pad } : { x1: a - pad, y1: kk, x2: z + pad, y2: kk });
  }
  return out;
}
export function stacked(m) {
  const n = floorsOf(m); if (!m || n < 2 || m._stacked) return m;
  const H = m.wallHeight || 2600, step = H + DECK, ext = (m.walls || []).filter((w) => w.type !== "int"), ints = (m.walls || []).filter((w) => w.type === "int");
  const ax = annexRects(m), extT = ext.find((w) => !isAnnexWall(m, w, ax))?.thickness || 300;
  const walls = ext.map((w, i) => {
    if (ax.length && isAnnexWall(m, w, ax)) return { ...w, h: H, annex: true };   // udestuen bliver i ét plan
    const extra = [];
    for (let k = 1; k < n; k++) {
      const own = m.levels?.[k]?.ext?.[i], ops = own || (w.openings || []).map(upperOpenings);
      for (const o of ops) extra.push({ ...o, sill: (o.sill || 0) + step * k, floor: k });
    }
    return extra.length ? { ...w, openings: [...(w.openings || []), ...extra] } : w;
  });
  // Indervægge: hver etage har sine egne (øvre etager arver stueplanets, indtil de er tegnet om)
  for (const w of ints) walls.push({ ...w, h: H });
  const inAnnex = (w) => ax.some((r) => inRect(r, (w.x1 + w.x2) / 2, (w.y1 + w.y2) / 2, -200));
  for (let k = 1; k < n; k++) for (const w of m.levels?.[k]?.walls || ints) if (!inAnnex(w)) walls.push({ ...w, z0: step * k, h: H, floor: k });
  // Husets facade over udestuens tag: fra første dæk og op til tagfoden ("facade" = tegnes som ydervæg, men tæller ikke med i husets omrids)
  for (const s of annexSeams(m, ax)) walls.push({ ...s, type: "int", facade: true, thickness: extT, openings: [], z0: H, h: (H + DECK) * (n - 1), floor: 1 });
  return { ...m, walls, wallHeight: H * n + DECK * (n - 1), floorHeight: H, _stacked: true };
}
/** Areal (m²) af bygningsdele i ét plan (udestue, garage, fløj) – de tæller kun med i stueetagen. */
export const lavAreal = (m) => annexRects(m).reduce((s, r) => s + ((r.x1 - r.x0) * (r.y1 - r.y0)) / 1e6, 0);
export function estimate(m) {
  const floors = floorsOf(m), baseH = m?._stacked ? m.floorHeight : m?.wallHeight; m = stacked(m);
  const H = (m.wallHeight || 2600) / 1000;
  let extLen = 0, extArea = 0, intLen = 0, extOpen = 0, intOpen = 0, winN = 0, winArea = 0, doorN = 0, doorArea = 0, wallVol = 0;
  for (const w of m.walls || []) {
    let g; try { g = wallGeom(w); } catch { continue; }
    const L = g.len / 1000, t = (w.thickness || (w.type === "ext" ? 300 : 108)) / 1000;
    let oArea = 0;
    for (const o of w.openings || []) {
      const a = ((o.width || 0) / 1000) * ((o.height || 0) / 1000); oArea += a;
      if (o.type === "door") { doorN++; doorArea += a; } else { winN++; winArea += a; }
    }
    const wH = w.h ? w.h / 1000 : H;
    // Ydervægsflade regnes pr. væg: en udestue er kun én etage høj, og husets facade over den tæller som ydervæg
    if (w.facade) extArea += L * wH;
    else if (w.type === "int") { intLen += L * (wH / H); intOpen += oArea; } else { extLen += L; extArea += L * wH; extOpen += oArea; }
    wallVol += Math.max(0, L * wH - oArea) * t;
  }
  const b = bounds(m), fw = b.w / 1000, fd = b.d / 1000, plan = roofPlan(m);
  // husets rigtige form (L, T …) – ikke den omskrevne firkant
  const foot = plan?.fri ? plan.areal : plan ? plan.parts.reduce((q, r) => q + ((r.x1 - r.x0) * (r.y1 - r.y0)) / 1e6, 0) : fw * fd;
  const roof = m.roof || { type: "flat" }, oh = (roof.overhang ?? 400) / 1000;
  let roofArea;
  if (plan && !roof.ingen) roofArea = buildRoof(m, plan, () => 0, () => {}).area;
  else if (roof.ingen) roofArea = 0;   // et rum inde i en bygning har intet tag
  else if (roof.type === "flat") roofArea = (fw + 2 * oh) * (fd + 2 * oh);
  else {
    const pitch = (roof.pitch ?? 30) * Math.PI / 180;
    const ridgeX = roof.ridgeAxis === "x" || (!roof.ridgeAxis && b.w >= b.d);
    const run = (ridgeX ? fd : fw) / 2 + oh, slope = run / Math.cos(pitch), spanLen = (ridgeX ? fw : fd) + 2 * oh;
    roofArea = 2 * slope * spanLen;
  }
  const r1 = (v) => Math.round(v * 10) / 10;
  return {
    footprintArea: r1(foot), perimeter: r1(extLen), wallHeight: H, floors, floorArea: r1(foot * floors - lavAreal(m) * (floors - 1)), floorHeight: (baseH || 2600) / 1000,
    extWallArea: r1(extArea - extOpen), intWallArea: r1(intLen * H - intOpen),
    roofArea: r1(roofArea), slabArea: m.slab === false ? 0 : r1(foot), wallVolume: Math.round(wallVol * 100) / 100,
    windows: winN, windowArea: r1(winArea), doors: doorN, doorArea: r1(doorArea),
  };
}

/** Facadetegning (elevation) for en side: "south" | "north" | "east" | "west". Koordinater i mm (u vandret, z lodret op). */
/** Tagets overside over murkronen, målt i ydervæggens midterlinje (0 uden valgt konstruktion) – så facade og snit får samme kip. */
function roofRise(m) {
  if (!m.build) return 0; const flat = !m.roof?.type || m.roof.type === "flat", t2 = ((m.walls || []).find((w) => w.type === "ext")?.thickness || 300) / 2;
  return REM + roofThickness(m).v + (flat ? 0 : Math.tan(((m.roof.pitch ?? 30) * Math.PI) / 180) * t2);
}
export function facade(m, side) {
  const b = bounds(m), H0 = m.wallHeight || 2600, H = H0 + roofRise(m);
  const horiz = side === "south" || side === "north";
  const width = horiz ? b.w : b.d;
  const roof = m.roof || { type: "flat" };
  const ridgeX = roof.ridgeAxis === "x" || (!roof.ridgeAxis && b.w >= b.d);
  const perp = ridgeX ? b.d : b.w;            // retningen taget hælder hen over
  const eaveSide = ridgeX ? horiz : !horiz;   // ser vi den lange (tagrende-)side?
  const mono = roof.type === "mono" || roof.type === "shed" || roof.type === "pult";
  let top = H, outline;
  if (!roof.type || roof.type === "flat") {
    outline = [[0, 0], [0, H], [width, H], [width, 0]];
  } else if (mono) {
    const acrossY = ridgeX, highZ = H + Math.tan((roof.pitch ?? 30) * Math.PI / 180) * ((acrossY ? b.d : b.w) + (m.build ? roofOH(m) : 0));
    const highSide = acrossY ? "north" : "east", lowSide = acrossY ? "south" : "west";
    if (side === highSide) { top = highZ; outline = [[0, 0], [0, highZ], [width, highZ], [width, 0]]; }
    else if (side === lowSide) { outline = [[0, 0], [0, H], [width, H], [width, 0]]; }
    else { top = highZ; outline = [[0, 0], [0, H], [width, highZ], [width, 0]]; }                     // gavl-ende: rampe lav→høj
  } else {
    const ridgeH = H + Math.tan((roof.pitch ?? 30) * Math.PI / 180) * (perp / 2);
    top = ridgeH;
    if (!eaveSide) outline = [[0, 0], [0, H], [width / 2, ridgeH], [width, H], [width, 0]];           // gavl/valm-ende: trekant
    else if (roof.type === "hip") { const i = Math.min(width / 2, perp / 2); outline = [[0, 0], [0, H], [i, ridgeH], [width - i, ridgeH], [width, H], [width, 0]]; } // valm: trapez
    else outline = [[0, 0], [0, ridgeH], [width, ridgeH], [width, 0]];                                 // gavltag tagrende-side: rektangel til ryg
  }
  // Sammensat hus (vinkel, T, ny tilbygning): silhuetten er det højeste punkt bag hvert sted på facaden – ikke ét tag over hele rammen
  const TT = tagTop(m);
  if (TT && TT.dele > 1) {
    const dyb = [...new Set([...(horiz ? TT.ys : TT.xs), ...Array.from({ length: 41 }, (_, i) => (horiz ? b.minY + (b.d * i) / 40 : b.minX + (b.w * i) / 40))])], u0 = horiz ? b.minX : b.minY;
    const us = [...new Set([...(horiz ? TT.xs : TT.ys).map((v) => v - u0), ...Array.from({ length: Math.ceil(width / 100) + 1 }, (_, i) => Math.min(width, i * 100))])].filter((u) => u >= 0 && u <= width).sort((p, q) => p - q).filter((u, i, L) => i === L.length - 1 || L[i + 1] - u > 5);   // punkter helt tæt på hinanden ville skjule et knæk
    const pr = us.map((u) => [u, Math.max(H0, ...dyb.map((v) => (horiz ? TT.z(u0 + u, v) : TT.z(v, u0 + u)) ?? 0))]), simp = pr.filter((p, k) => k === 0 || k === pr.length - 1 || Math.abs(pr[k - 1][1] + ((pr[k + 1][1] - pr[k - 1][1]) * (p[0] - pr[k - 1][0])) / Math.max(1, pr[k + 1][0] - pr[k - 1][0]) - p[1]) > 2);
    outline = [[0, 0], ...simp, [width, 0]]; top = Math.max(...pr.map((p) => p[1]));
  }
  const openings = [];
  for (const w of m.walls || []) {
    if (w.type === "int") continue;
    const along = Math.abs(w.x2 - w.x1) >= Math.abs(w.y2 - w.y1);
    let faces;
    if (along) { const yy = (w.y1 + w.y2) / 2; faces = (yy - b.minY) <= (b.maxY - yy) ? "south" : "north"; }
    else { const xx = (w.x1 + w.x2) / 2; faces = (xx - b.minX) <= (b.maxX - xx) ? "west" : "east"; }
    if (faces !== side) continue;
    let g; try { g = wallGeom(w); } catch { continue; }
    for (const o of w.openings || []) {
      const cx = w.x1 + (w.x2 - w.x1) * (o.pos / g.len), cy = w.y1 + (w.y2 - w.y1) * (o.pos / g.len);
      const wd = o.width * Math.abs(horiz ? g.ux : g.uy) > 0.999 * o.width ? o.width : Math.round(o.width * Math.abs(horiz ? g.ux : g.uy));   // på en skrå væg ses vinduet smallere
      const u = (horiz ? cx - b.minX : cy - b.minY) - wd / 2;
      openings.push({ u, sill: o.sill || 0, w: wd, h: o.height, type: o.type, style: o.style, ny: o.phase === "ny" || w.phase === "ny" });
    }
  }
  return { side, width, top, eave: H0, outline, openings };
}

/** Facade som DXF (LINE-entiteter) – kan importeres i AutoCAD/BricsCAD/Revit. */
export function facadeDXF(m, side) {
  const f = facade(m, side);
  let s = dxfHeader();
  for (let i = 0; i < f.outline.length - 1; i++) s += dxfLine(f.outline[i], f.outline[i + 1], LAYERS.walls[0]);
  s += dxfLine(f.outline[f.outline.length - 1], f.outline[0], LAYERS.walls[0]);
  s += dxfLine([0, 0], [f.width, 0], LAYERS.walls[0]);                                   // terræn
  if (f.top > f.eave) s += dxfLine([0, f.eave], [f.width, f.eave], LAYERS.dims[0]);       // tagrendelinje
  s += dxfText(f.width / 2, -500, 200, (f.width / 1000).toFixed(2) + " m", LAYERS.dims[0]) + dxfText(-700, f.top / 2, 200, (f.top / 1000).toFixed(2) + " m", LAYERS.dims[0]);
  for (const o of f.openings) {
    const x0 = o.u, x1 = o.u + o.w, z0 = o.sill, z1 = o.sill + o.h, lay = o.type === "door" ? LAYERS.doors[0] : LAYERS.windows[0];
    s += dxfLine([x0, z0], [x1, z0], lay) + dxfLine([x1, z0], [x1, z1], lay) + dxfLine([x1, z1], [x0, z1], lay) + dxfLine([x0, z1], [x0, z0], lay);
  }
  const N = m.noter?.["f:" + side];   // noter og mål, der er sat på facaden. Arket måler fra ydersiden, facade() fra væggenes midte
  if (N?.length) { const t = (m.walls?.find((w) => w.type !== "int")?.thickness || 300) / 2, b = bounds(m), W = (side === "south" || side === "north" ? b.w : b.d) + 2 * t, o = (W - f.width) / 2, D = detaljeDXF({ detalje: N, lag: m.lag }), T = ([x, y]) => [x - o, y]; s = s.replace(dxfHeader(), dxfHeader(D.lag.map((l) => [l.navn, l.farve]))); for (const l of D.linjer) s += dxfLine(T(l.a), T(l.b), l.lag); for (const q of D.tekster) s += dxfText(q.x - o, q.y, q.h, q.t, q.lag); }
  return s + "0\nENDSEC\n0\nEOF\n";
}

/** Snittegning (vertikalt snit). axis "x" = snitplan vinkelret på X (vandret akse = Y); "y" omvendt.
 *  Default: snit vinkelret på rygningen gennem midten, så tagets form ses. Koordinater i mm (u vandret, z op). */
export function section(m, axis, frac = 0.5) {
  m = stacked(m);
  const b = bounds(m), H0 = m.wallHeight || 2600, H = H0 + roofRise(m), tv = roofThickness(m).v;
  const roof = m.roof || { type: "flat" };
  const ridgeX = roof.ridgeAxis === "x" || (!roof.ridgeAxis && b.w >= b.d);
  axis = axis || (ridgeX ? "x" : "y");
  const f = Math.min(0.98, Math.max(0.02, Number.isFinite(+frac) ? +frac : 0.5));
  const pos = axis === "x" ? b.minX + b.w * f : b.minY + b.d * f;
  const h0 = axis === "x" ? b.minY : b.minX, width = axis === "x" ? b.d : b.w;
  const slopesAcross = axis === "x" ? ridgeX : !ridgeX;
  const mono = roof.type === "mono" || roof.type === "shed" || roof.type === "pult";
  let top = H, outline;
  if (!roof.type || roof.type === "flat") { outline = [[0, 0], [0, H], [width, H], [width, 0]]; }
  else if (mono) {
    const highZ = H + Math.tan((roof.pitch ?? 30) * Math.PI / 180) * (width + (m.build ? roofOH(m) : 0));
    if (slopesAcross) { top = highZ; outline = [[0, 0], [0, H], [width, highZ], [width, 0]]; }          // rampe lav→høj
    else { const midZ = (H + highZ) / 2; top = midZ; outline = [[0, 0], [0, midZ], [width, midZ], [width, 0]]; }
  } else {
    const ridgeH = H + Math.tan((roof.pitch ?? 30) * Math.PI / 180) * (width / 2);
    top = ridgeH;
    if (!slopesAcross) outline = [[0, 0], [0, ridgeH], [width, ridgeH], [width, 0]];
    else if (roof.type === "hip") { const i = Math.min(width / 2, width / 2); outline = [[0, 0], [0, H], [i, ridgeH], [width - i, ridgeH], [width, H], [width, 0]]; }
    else outline = [[0, 0], [0, H], [width / 2, ridgeH], [width, H], [width, 0]];
  }
  // Sammensat hus (L, T …): tagets profil aflæses i snittets placering – ikke ét tag over hele rammen
  const plan = roofPlan(m);
  if (plan && plan.parts.length > 1) {
    const pr = [];
    for (let u = 0; u <= width + 1; u += 50) { const z = roofHeightAt(m, plan, axis === "x" ? pos : h0 + u, axis === "x" ? h0 + u : pos); pr.push([Math.min(u, width), z == null ? 0 : z + tv]); }
    const simp = pr.filter((p, k) => k === 0 || k === pr.length - 1 || Math.abs((pr[k - 1][1] + pr[k + 1][1]) / 2 - p[1]) > 2);
    outline = [[0, 0], ...simp, [width, 0]]; top = Math.max(H, ...simp.map((p) => p[1]));
  }
  const cuts = [];
  for (const w of m.walls || []) {
    const a = axis === "x" ? w.x1 : w.y1, c = axis === "x" ? w.x2 : w.y2;
    if (Math.abs(c - a) <= 1) continue;                       // væg parallel med snittet → ikke snittet
    if (Math.min(a, c) - 1 > pos || pos > Math.max(a, c) + 1) continue;
    const t = (pos - a) / (c - a);
    const hx = axis === "x" ? (w.y1 + (w.y2 - w.y1) * t) : (w.x1 + (w.x2 - w.x1) * t);
    const th = w.thickness || (w.type === "ext" ? 300 : 108);
    let g; try { g = wallGeom(w); } catch { continue; }
    let gap = null; const along = t * g.len;
    for (const o of w.openings || []) if (Math.abs(o.pos - along) <= o.width / 2) { gap = { sill: o.sill || 0, h: o.height, type: o.type }; break; }
    // højde = væggens top over terræn; z0 = hvor den begynder (husets facade over en udestue begynder ved første dæk)
    cuts.push({ u: hx - h0, th, ...(w.vt ? { vt: w.vt, type: w.type === "int" ? "int" : "ext", vende: axis === "x" ? !!w.vende === g.ny > 0 : !!w.vende === g.nx > 0 } : {}), height: (w.z0 || 0) + (w.h || H0), z0: w.z0 || 0, gap: w.z0 ? null : gap });
  }
  return { axis, pos, frac: f, h0, width, top, eave: H0, outline, cuts, slopesAcross, ridgeX };
}

/** Snit som DXF. */
export function sectionDXF(m, axis, frac = 0.5) {
  const s0 = section(m, axis, frac); let s = dxfHeader();
  for (let i = 0; i < s0.outline.length - 1; i++) s += dxfLine(s0.outline[i], s0.outline[i + 1], LAYERS.walls[0]);
  s += dxfLine(s0.outline[s0.outline.length - 1], s0.outline[0], LAYERS.walls[0]);
  s += dxfLine([0, 0], [s0.width, 0], LAYERS.walls[0]);
  for (const c of s0.cuts) {
    const x0 = c.u - c.th / 2, x1 = c.u + c.th / 2;
    s += dxfLine([x0, c.z0 || 0], [x0, c.height], LAYERS.walls[0]) + dxfLine([x1, c.z0 || 0], [x1, c.height], LAYERS.walls[0]) + dxfLine([x0, c.height], [x1, c.height], LAYERS.walls[0]);
    if (c.gap) { const lay = c.gap.type === "door" ? LAYERS.doors[0] : LAYERS.windows[0]; s += dxfLine([x0, c.gap.sill], [x1, c.gap.sill], lay) + dxfLine([x0, c.gap.sill + c.gap.h], [x1, c.gap.sill + c.gap.h], lay); }
  }
  s += dxfText(s0.width / 2, -500, 200, (s0.width / 1000).toFixed(2) + " m", LAYERS.dims[0]) + dxfText(-700, s0.top / 2, 200, (s0.top / 1000).toFixed(2) + " m", LAYERS.dims[0]);
  return s + "0\nENDSEC\n0\nEOF\n";
}

/** 3D-model som ASCII-STL (til 3D-print og slicing). Trekantér quads. */
export function toSTL(m) {
  const { vertices: V, faces } = mesh3d(m);
  const tri = (a, b, c) => {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const L = Math.hypot(n[0], n[1], n[2]) || 1; n = n.map((x) => x / L);
    const vx = (p) => `${p[0]} ${p[1]} ${p[2]}`;
    return `facet normal ${vx(n)}\nouter loop\nvertex ${vx(a)}\nvertex ${vx(b)}\nvertex ${vx(c)}\nendloop\nendfacet\n`;
  };
  let s = "solid jarvis\n";
  for (const f of faces) { const p = (f.v || []).map((i) => V[i]).filter(Boolean); if (p.length >= 3) { s += tri(p[0], p[1], p[2]); if (p.length === 4) s += tri(p[0], p[2], p[3]); } }
  return s + "endsolid jarvis\n";
}

// ---------------- 2D plangeometri ----------------
/** Bygger 2D-plan som lister af segmenter pr. lag. Vægge tegnes med dobbeltlinje og rigtige huller ved åbninger. */
export function plan2d(m) {
  const L = { walls: [], openings: [], doors: [], windows: [], dims: [], text: [] };
  for (const w of m.walls) {
    const g = wallGeom(w);
    const t = w.thickness || (w.type === "ext" ? 300 : 108);
    const h = t / 2;
    const offs = (s) => [[w.x1 + g.nx * s * h, w.y1 + g.ny * s * h], [w.x2 + g.nx * s * h, w.y2 + g.ny * s * h]];
    // Sorter åbninger langs væggen og byg intervaller af solid væg
    const ops = [...(w.openings || [])].sort((a, b) => a.pos - b.pos);
    for (const side of [1, -1]) {
      const [p0, p1] = offs(side);
      let cursor = 0;
      for (const o of ops) {
        const a = o.pos - o.width / 2, b = o.pos + o.width / 2;
        L.walls.push([along2(p0, p1, cursor / g.len), along2(p0, p1, a / g.len)]);
        cursor = b;
      }
      L.walls.push([along2(p0, p1, cursor / g.len), p1]);
    }
    // Endekapper
    L.walls.push(offs(1).map((p, i) => [p, offs(-1)[i]])[0]); // start-kap
    L.walls.push([offs(1)[1], offs(-1)[1]]); // slut-kap
    // Åbninger: karme + symbol
    for (const o of ops) {
      const c = along(w, o.pos, g);
      const a0 = along(w, o.pos - o.width / 2, g), a1 = along(w, o.pos + o.width / 2, g);
      // jambe-linjer (karm) på tværs
      L.openings.push([[a0[0] + g.nx * h, a0[1] + g.ny * h], [a0[0] - g.nx * h, a0[1] - g.ny * h]]);
      L.openings.push([[a1[0] + g.nx * h, a1[1] + g.ny * h], [a1[0] - g.nx * h, a1[1] - g.ny * h]]);
      if (o.type === "door" && o.open) {
        // åben passage (fx gang → stue): kun karmene
      } else if (o.type === "door" && o.style === "garage") {   // port: stiplet linje i murens forkant, intet dørslag
        L.windows.push([[a0[0] + g.nx * h, a0[1] + g.ny * h], [a1[0] + g.nx * h, a1[1] + g.ny * h]], [[a0[0] - g.nx * h, a0[1] - g.ny * h], [a1[0] - g.nx * h, a1[1] - g.ny * h]]);
      } else if (o.type === "door") {
        L.doors.push(...doorSwing(o, a0, a1, g));
      } else {
        // vindue: tre linjer i karmen
        for (const s of [0.5, 0, -0.5]) {
          L.windows.push([[a0[0] + g.nx * h * s * 1, a0[1] + g.ny * h * s], [a1[0] + g.nx * h * s, a1[1] + g.ny * h * s]]);
        }
      }
    }
  }
  // Mål (samlet bredde og dybde)
  const b = bounds(m);
  const off = 900;
  L.dims.push(dim([b.minX, b.minY - off], [b.maxX, b.minY - off], b.w, "h"));
  L.dims.push(dim([b.minX - off, b.minY], [b.minX - off, b.maxY], b.d, "v"));
  // Rumtekster
  for (const lb of m.labels || []) L.text.push({ x: lb.x, y: lb.y, text: lb.text, h: 200 });
  return L;
}

/** Dørens tegn i planen: dørblad + slag. o.hs = hængsel i den anden side, o.vend = åbner den anden vej, o.slag = "dobbelt" | "skyde" | "fold". */
export function doorSwing(o, a0, a1, g) {
  const s = o.vend ? -1 : 1, nx = g.uy * s, ny = -g.ux * s, blad = (h, til, b) => { const v = Math.atan2(til[1] - h[1], til[0] - h[0]); return [[h, [h[0] + nx * b, h[1] + ny * b]], arc(h, b, Math.atan2(ny, nx), v)]; };
  const mid = [(a0[0] + a1[0]) / 2, (a0[1] + a1[1]) / 2], b = o.width, slag = o.slag || (o.style === "skyde" ? "skyde" : o.style === "fransk" ? "dobbelt" : "");
  if (slag === "dobbelt") return [...blad(a0, a1, b / 2), ...blad(a1, a0, b / 2)];
  if (slag === "skyde") { const f = 60 * s, u = o.hs ? -1 : 1, p = (c, t) => [c[0] + g.nx * f * t, c[1] + g.ny * f * t]; return [[p(a0, 1), p(a1, 1)], [p([a0[0] - g.ux * b * 0.9 * u, a0[1] - g.uy * b * 0.9 * u], 1.9), p([a1[0] - g.ux * b * 0.9 * u, a1[1] - g.uy * b * 0.9 * u], 1.9)]]; }
  if (slag === "fold") { const q = b / 4, h = o.hs ? a1 : a0, u = o.hs ? -1 : 1, pt = (i, ud) => [h[0] + g.ux * u * q * i + nx * ud, h[1] + g.uy * u * q * i + ny * ud]; return [[h, pt(0.5, q), pt(1, 0), pt(1.5, q), pt(2, 0)]]; }
  return o.hs ? blad(a1, a0, b) : blad(a0, a1, b);
}
function along2(p0, p1, t) { return [p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t]; }
function arc(center, r, a0, a1, _s) {
  const pts = [], steps = 10;
  let d = a1 - a0; while (d < 0) d += Math.PI * 2; if (d > Math.PI) d -= Math.PI * 2;
  for (let i = 0; i <= steps; i++) { const a = a0 + (d * i) / steps; pts.push([center[0] + Math.cos(a) * r, center[1] + Math.sin(a) * r]); }
  return pts;
}
function dim(p0, p1, value, dir) {
  const txt = (value / 1000).toFixed(2).replace(".", ",") + " m";
  const mid = [(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2];
  return { p0, p1, txt, mid, dir };
}

// ---------------- 3D-geometri (mesh: vertices + faces) ----------------
/** Bygger en 3D-mesh af vægge (med huller), gulvplade og tag. Returnerer {vertices:[[x,y,z]], faces:[[i,j,k,...]], groups}. */
export function mesh3d(m) {
  m = stacked(m);
  const V = [], F = [], groups = {}, lines = { roof: [] }, marks = {};
  const addV = (x, y, z) => { V.push([r3(x), r3(y), r3(z)]); return V.length - 1; };
  const quad = (a, b, c, d, g, lav) => { F.push({ v: [a, b, c, d], g, ...(lav ? { lav: true } : {}) });   // lav = gavl på en fløj i ét plan
    (groups[g] ||= []).push(F.length - 1); };

  for (const w of m.walls) {
    const gg = wallGeom(w), v0 = V.length, zb = w.z0 || 0;
    const t = w.thickness || (w.type === "ext" ? 300 : 108);
    const h = t / 2, H = w.h || m.wallHeight, ge = w.gering || gering(m, w) || [0, 0];   // skrå hjørner samles i gering
    const ops = [...(w.openings || [])].sort((a, b) => a.pos - b.pos);
    for (const side of [1, -1]) {
      const sx = gg.nx * h * side, sy = gg.ny * h * side;
      // Byg facen som lodrette paneler mellem åbninger, og over/under hver åbning
      const fra = -(ge[0] || 0) * h * side, til = gg.len + (ge[1] || 0) * h * side; let cursor = fra;
      const panel = (d0, d1, z0, z1) => {
        const [x0, y0] = along(w, d0, gg), [x1, y1] = along(w, d1, gg);
        const a = addV(x0 + sx, y0 + sy, z0), b = addV(x1 + sx, y1 + sy, z0), c = addV(x1 + sx, y1 + sy, z1), e = addV(x0 + sx, y0 + sy, z1);
        quad(a, b, c, e, "wall");
      };
      for (const col of openingColumns(ops)) {
        const { a, b } = col; let z = 0;
        if (a > cursor) panel(cursor, a, 0, H);         // fuld væg før åbning
        for (const g of col.gaps) { if (g.z0 > z) panel(a, b, z, Math.min(H, g.z0)); z = Math.max(z, g.z1); }   // brystning under vindue / væg mellem etagernes vinduer
        if (z < H) panel(a, b, z, H);                    // over øverste åbning
        cursor = b;
      }
      if (cursor < til) panel(cursor, til, 0, H);
    }
    // top og bund af væggen + endekapper (forenklet: lukkede ender)
    const capEnds = [[0, 1], [gg.len, 1]];
    for (const [d, _] of capEnds) {
      const k = d ? (ge[1] || 0) * h : -(ge[0] || 0) * h, [x, y] = along(w, d + k, gg), [x2, y2] = along(w, d - k, gg);
      const a = addV(x + gg.nx * h, y + gg.ny * h, 0), b = addV(x2 - gg.nx * h, y2 - gg.ny * h, 0),
        c = addV(x2 - gg.nx * h, y2 - gg.ny * h, H), e = addV(x + gg.nx * h, y + gg.ny * h, H);
      quad(a, b, c, e, "wall");
    }
    if (zb) for (let i = v0; i < V.length; i++) V[i][2] = r3(V[i][2] + zb);   // indervæg på en øvre etage
  }
  const b = bounds(m);
  const plan = roofPlan(m);
  if (m.slab !== false) {
    // gulvpladen følger husets form: én plade pr. del (L-, T- og U-huse får ikke et gulv i det tomme hjørne)
    if (plan?.fri) for (const [i, j, k] of trekanter(plan.poly)) { const c = addV(...plan.poly[k], 0); quad(addV(...plan.poly[i], 0), addV(...plan.poly[j], 0), c, c, "slab"); }
    else for (const r of plan ? plan.parts : slabRects(m) || [{ x0: b.minX, y0: b.minY, x1: b.maxX, y1: b.maxY }]) quad(addV(r.x0, r.y0, 0), addV(r.x1, r.y0, 0), addV(r.x1, r.y1, 0), addV(r.x0, r.y1, 0), "slab");
  }
  const dele = roofModels(m);
  if (!m.roof?.ingen) for (const d of dele) { const pl = d === m ? plan : roofPlan(d); if (pl) buildRoof(d, pl, addV, quad, lines.roof, marks); else addRoof(d, bounds(d), addV, quad); }
  return { vertices: V, faces: F, groups, bounds: b, lines, marks, roofParts: plan?.parts.length || 1, roofPlanned: !!plan, roofFri: !!plan?.fri };
}

function addRoof(m, b, addV, quad) {
  const roof = m.roof || { type: "flat" };
  const oh = roof.overhang ?? 400;
  const x0 = b.minX - oh, x1 = b.maxX + oh, y0 = b.minY - oh, y1 = b.maxY + oh, base = m.wallHeight;
  if (roof.type === "flat") {
    const a = addV(x0, y0, base), bb = addV(x1, y0, base), c = addV(x1, y1, base), d = addV(x0, y1, base);
    quad(a, bb, c, d, "roof"); return;
  }
  const pitch = (roof.pitch ?? 30) * Math.PI / 180;
  const ridgeX = roof.ridgeAxis === "x" || (!roof.ridgeAxis && b.w >= b.d);
  if (roof.type === "mono" || roof.type === "shed" || roof.type === "pult") {
    // Ensidet tag (pulttag): én skrå flade. Høj side mod +akse (nord/øst).
    const acrossY = ridgeX, span = acrossY ? (y1 - y0) : (x1 - x0), highZ = base + Math.tan(pitch) * span;
    if (acrossY) {
      quad(addV(x0, y0, base), addV(x1, y0, base), addV(x1, y1, highZ), addV(x0, y1, highZ), "roof");
      quad(addV(x0, y0, base), addV(x0, y1, base), addV(x0, y1, highZ), addV(x0, y1, highZ), "wall");
      quad(addV(x1, y0, base), addV(x1, y1, base), addV(x1, y1, highZ), addV(x1, y1, highZ), "wall");
    } else {
      quad(addV(x0, y0, base), addV(x0, y1, base), addV(x1, y1, highZ), addV(x1, y0, highZ), "roof");
      quad(addV(x0, y0, base), addV(x1, y0, base), addV(x1, y0, highZ), addV(x1, y0, highZ), "wall");
      quad(addV(x0, y1, base), addV(x1, y1, base), addV(x1, y1, highZ), addV(x1, y1, highZ), "wall");
    }
    return;
  }
  if (roof.type === "hip") {
    // Valmtag: fire skrå flader (to trapezer + to endetrekanter) der mødes i en forkortet ryg.
    if (ridgeX) {
      const yc = (y0 + y1) / 2, inset = (y1 - y0) / 2, ridgeH = base + Math.tan(pitch) * inset;
      const rA = addV(x0 + inset, yc, ridgeH), rB = addV(x1 - inset, yc, ridgeH);
      quad(addV(x0, y0, base), addV(x1, y0, base), rB, rA, "roof");   // forside
      quad(addV(x1, y1, base), addV(x0, y1, base), rA, rB, "roof");   // bagside
      quad(addV(x0, y1, base), addV(x0, y0, base), rA, rA, "roof");   // venstre valm (trekant)
      quad(addV(x1, y0, base), addV(x1, y1, base), rB, rB, "roof");   // højre valm (trekant)
    } else {
      const xc = (x0 + x1) / 2, inset = (x1 - x0) / 2, ridgeH = base + Math.tan(pitch) * inset;
      const rA = addV(xc, y0 + inset, ridgeH), rB = addV(xc, y1 - inset, ridgeH);
      quad(addV(x0, y1, base), addV(x0, y0, base), rA, rB, "roof");
      quad(addV(x1, y0, base), addV(x1, y1, base), rB, rA, "roof");
      quad(addV(x0, y0, base), addV(x1, y0, base), rA, rA, "roof");
      quad(addV(x1, y1, base), addV(x0, y1, base), rB, rB, "roof");
    }
    return;
  }
  if (ridgeX) {
    const ridgeH = base + Math.tan(pitch) * (b.d / 2 + oh);
    const yc = (y0 + y1) / 2;
    const rA = addV(x0, yc, ridgeH), rB = addV(x1, yc, ridgeH);
    quad(addV(x0, y0, base), addV(x1, y0, base), rB, rA, "roof");
    quad(addV(x0, y1, base), addV(x1, y1, base), rB, rA, "roof");
  } else {
    const ridgeH = base + Math.tan(pitch) * (b.w / 2 + oh);
    const xc = (x0 + x1) / 2;
    const rA = addV(xc, y0, ridgeH), rB = addV(xc, y1, ridgeH);
    quad(addV(x0, y0, base), addV(x0, y1, base), rB, rA, "roof");
    quad(addV(x1, y0, base), addV(x1, y1, base), rB, rA, "roof");
  }
}

// ---------------- DXF (AutoCAD R12 ASCII – importeres af AutoCAD, Revit, BricsCAD, LibreCAD) ----------------
const LAYERS = { walls: ["WALL", 7], openings: ["OPENING", 3], doors: ["DOOR", 5], windows: ["WINDOW", 4], dims: ["DIM", 1], text: ["TEXT", 2], slab: ["SLAB", 8], roof: ["ROOF", 6] };

function dxfHeader(egne = []) {
  const tbl = [...Object.values(LAYERS), ...egne].map(([name, col]) =>
    `0\nLAYER\n2\n${name}\n70\n0\n62\n${col}\n6\nCONTINUOUS`).join("\n");
  return `0\nSECTION\n2\nHEADER\n9\n$ACADVER\n1\nAC1009\n9\n$DWGCODEPAGE\n3\nANSI_1252\n9\n$INSUNITS\n70\n4\n0\nENDSEC\n` +
    `0\nSECTION\n2\nTABLES\n0\nTABLE\n2\nLAYER\n70\n${Object.keys(LAYERS).length + egne.length}\n${tbl}\n0\nENDTAB\n0\nENDSEC\n` +
    `0\nSECTION\n2\nENTITIES\n`;
}
const dxfLine = (p0, p1, layer) => `0\nLINE\n8\n${layer}\n10\n${r3(p0[0])}\n20\n${r3(p0[1])}\n30\n0\n11\n${r3(p1[0])}\n21\n${r3(p1[1])}\n31\n0\n`;
// R12 (AC1009) kender ikke LWPOLYLINE – brug POLYLINE + VERTEX + SEQEND.
const dxfPoly = (pts, layer, closed = 0) => `0\nPOLYLINE\n8\n${layer}\n66\n1\n10\n0\n20\n0\n30\n0\n70\n${closed ? 1 : 0}\n` +
  pts.map((p) => `0\nVERTEX\n8\n${layer}\n10\n${r3(p[0])}\n20\n${r3(p[1])}\n30\n0\n`).join("") + `0\nSEQEND\n8\n${layer}\n`;
/** DXF-tekst: tegn uden for ASCII skrives som \U+XXXX (AutoCAD/BricsCAD/LibreCAD), så æ/ø/å ikke bliver til mojibake. */
export const dxfString = (s) => String(s ?? "").replace(/[\r\n]+/g, " ").replace(/[^\x20-\x7e]/gu, (ch) => "\\U+" + ch.codePointAt(0).toString(16).toUpperCase().padStart(4, "0"));
const dxfText = (x, y, h, s, layer) => `0\nTEXT\n8\n${layer}\n10\n${r3(x)}\n20\n${r3(y)}\n40\n${h}\n1\n${dxfString(s)}\n`;

/** 2D-plantegning som DXF. */
export function toDXF(m) {
  const L = plan2d(m), D = m.detalje?.length ? detaljeDXF(m) : null;
  let s = dxfHeader(D ? D.lag.map((l) => [l.navn, l.farve]) : []);
  for (const seg of L.walls) s += dxfLine(seg[0], seg[1], LAYERS.walls[0]);
  for (const seg of L.openings) s += dxfLine(seg[0], seg[1], LAYERS.openings[0]);
  for (const seg of L.doors) s += seg.length > 2 ? dxfPoly(seg, LAYERS.doors[0]) : dxfLine(seg[0], seg[1], LAYERS.doors[0]);
  for (const seg of L.windows) s += dxfLine(seg[0], seg[1], LAYERS.windows[0]);
  for (const d of L.dims) {
    s += dxfLine(d.p0, d.p1, LAYERS.dims[0]);
    s += dxfText(d.mid[0] + (d.dir === "v" ? -250 : 0), d.mid[1] + (d.dir === "h" ? 120 : 0), 180, d.txt, LAYERS.dims[0]);
  }
  for (const t of L.text) s += dxfText(t.x, t.y, t.h, t.text, LAYERS.text[0]);
  if (D) { for (const l of D.linjer) s += dxfLine(l.a, l.b, l.lag); for (const c of D.cirkler) s += `0\nCIRCLE\n8\n${c.lag}\n10\n${r3(c.x)}\n20\n${r3(c.y)}\n30\n0\n40\n${r3(c.r)}\n`; for (const t of D.tekster) s += dxfText(t.x, t.y, t.h, t.t, t.lag); }
  return s + "0\nENDSEC\n0\nEOF\n";
}

/** 3D-model som DXF med 3DFACE (triangulerede quads). */
export function toDXF3D(m) {
  const { vertices: V, faces: F } = mesh3d(m);
  let s = dxfHeader();
  for (const f of F) {
    const layer = (LAYERS[f.g] || LAYERS.walls)[0];
    const p = f.v.map((i) => V[i]);
    const quad = p.length === 4 ? p : [p[0], p[1], p[2], p[2]];
    s += `0\n3DFACE\n8\n${layer}\n` + quad.map((pt, i) => `${10 + i}\n${pt[0]}\n${20 + i}\n${pt[1]}\n${30 + i}\n${pt[2]}\n`).join("");
  }
  return s + "0\nENDSEC\n0\nEOF\n";
}

// ---------------- OBJ (generisk 3D – Blender, SketchUp, de fleste viewere) ----------------
export function toOBJ(m) {
  const { vertices: V, faces: F } = mesh3d(m);
  let s = "# Jarvis CAD – mål i meter\n";
  for (const [x, y, z] of V) s += `v ${r3(x / 1000)} ${r3(z / 1000)} ${r3(-y / 1000)}\n`; // Y op, højrehåndet
  let g = "";
  for (const f of F) {
    if (f.g !== g) { g = f.g; s += `g ${g}\n`; }
    s += "f " + f.v.map((i) => i + 1).join(" ") + "\n";
  }
  return s;
}

// ---------------- STEP AP214 (ISO 10303-21) – til maskin-CAD (Fusion, SolidWorks, FreeCAD, Inventor) ----------------
// Hver flade i 3D-modellen bliver en plan flade (FACE_SURFACE på et PLANE, afgrænset af en POLY_LOOP) i én
// SHELL_BASED_SURFACE_MODEL – det samme, som mesh-til-STEP-konvertere skriver. Mål i millimeter, Z op.
// Med fuld produktstruktur (PRODUCT → … → SHAPE_DEFINITION_REPRESENTATION), så programmerne placerer den rigtigt.
/** Fladens normal (Newells metode – robust for firkanter, der ikke er helt plane). null = udartet flade. */
export function faceNormal(P) {
  let x = 0, y = 0, z = 0;
  for (let i = 0; i < P.length; i++) {
    const [ax, ay, az] = P[i], [bx, by, bz] = P[(i + 1) % P.length];
    x += (ay - by) * (az + bz); y += (az - bz) * (ax + bx); z += (ax - bx) * (ay + by);
  }
  const L = Math.hypot(x, y, z);
  return L < 1e-9 ? null : [x / L, y / L, z / L];
}

/**
 * Væggene som massive kasser (til STEP som legemer): én kasse pr. fuldhøjde-stykke mellem åbninger, plus brystning under
 * og overligger over hver åbning. → [{corners: 8 punkter [x,y,z], volume mm³}]. Rene tal – testes i node.
 */
export function wallBoxes(m) {
  const out = [];
  for (const w of m.walls || []) {
    const g = wallGeom(w);
    if (!(g.len > 1)) continue;
    const t = w.thickness || (w.type === "ext" ? 300 : 108), h = t / 2, H = w.h || m.wallHeight || 2600, zb = w.z0 || 0;
    const ge = gering(m, w), E0 = [0, g.len].map((d, i) => ({ d, k: ge ? (i ? 1 : -1) * (ge[i] || 0) * h : 0 }));   // i skrå hjørner rækker siderne forskelligt
    const box = (d0, d1, z0, z1) => {
      if (d1 - d0 < 1 || z1 - z0 < 1) return; z0 += zb; z1 += zb;
      const [x0, y0] = along(w, d0, g), [x1, y1] = along(w, d1, g);
      const P = (x, y, s, z) => { const e = E0.find((q) => q.k && (q.d === d0 ? x === x0 && y === y0 : q.d === d1 && x === x1 && y === y1)), k = e ? e.k * s : 0; return [r3(x + g.nx * h * s + g.ux * k), r3(y + g.ny * h * s + g.uy * k), r3(z)]; };
      out.push({ corners: [P(x0, y0, -1, z0), P(x1, y1, -1, z0), P(x1, y1, 1, z0), P(x0, y0, 1, z0),
        P(x0, y0, -1, z1), P(x1, y1, -1, z1), P(x1, y1, 1, z1), P(x0, y0, 1, z1)], volume: (d1 - d0) * t * (z1 - z0) });
    };
    let cursor = 0;
    for (const col of openingColumns(w.openings, g.len)) {
      const a = Math.max(cursor, col.a), b = col.b; let z = 0;
      if (b <= a) continue;
      box(cursor, a, 0, H);
      for (const gp of col.gaps) { if (gp.z0 > z) box(a, b, z, Math.min(H, gp.z0)); z = Math.max(z, Math.min(H, gp.z1)); }
      if (z < H) box(a, b, z, H);
      cursor = b;
    }
    box(cursor, g.len, 0, H);
  }
  return out;
}
// Kassens 6 sider som hjørne-indeks (bund, top, fire sider); retningen vendes udad i toSTEP
const BOX_FACES = [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]];
export const SLAB_T = 100, ROOF_T = 250, GABLE_T = 300;   // gulvplade, tagplade og gavltrekant (mm) i STEP-legemerne

function polyArea(P) {
  const n = faceNormal(P); if (!n) return 0;
  let x = 0, y = 0, z = 0;
  for (let i = 0; i < P.length; i++) {
    const a = P[i], b = P[(i + 1) % P.length];
    x += a[1] * b[2] - a[2] * b[1]; y += a[2] * b[0] - a[0] * b[2]; z += a[0] * b[1] - a[1] * b[0];
  }
  return Math.abs(x * n[0] + y * n[1] + z * n[2]) / 2;
}

/**
 * Gulv og tag som plader med tykkelse (til STEP som legemer): hver flade forskydes langs sin normal → et lukket prisme.
 * Gulvet går nedad (under z = 0), tagpladerne indad/nedad fra tagfladen, gavltrekanter (pulttag) indad mod huset.
 * → [{pts: [[x,y,z]…], faces: [[indeks…]…], volume}]
 */
export function plateSolids(m) {
  const { vertices: V, faces: F, bounds: b } = mesh3d(m), H = m.wallHeight || 2600, out = [];
  const cx = (b.minX + b.maxX) / 2, cy = (b.minY + b.maxY) / 2;
  for (const f of F) {
    // samme punkt kan stå to gange med hvert sit indeks (trekanter lavet som firkanter) – fjern efter koordinater
    const P = [];
    for (const i of f.v || []) { const p = V[i]; if (p && !P.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) < 0.01)) P.push(p); }
    if (P.length < 3) continue;
    const n = faceNormal(P);
    if (!n) continue;
    const top = Math.max(...P.map((p) => p[2]));
    let t, dir;
    if (f.g === "slab") { t = SLAB_T; dir = [0, 0, -1]; }
    else if (f.g === "roof") { const T = roofThickness(m).v; t = T || ROOF_T; dir = T ? [0, 0, 1] : n[2] >= 0 ? n.map((v) => -v) : n; }   // med valgt konstruktion ligger taget oven på spærenes underside; lodret forskudt, så fladerne mødes i rygningen
    else if (f.g === "wall" && (f.lav || top > H + 1)) {          // gavl over væghøjden (pulttagets sider)
      t = GABLE_T;
      const mid = P.reduce((a, p) => [a[0] + p[0] / P.length, a[1] + p[1] / P.length], [0, 0]);
      dir = (cx - mid[0]) * n[0] + (cy - mid[1]) * n[1] >= 0 ? n : n.map((v) => -v);
    } else continue;
    const k = P.length, Q = P.map((p) => [r3(p[0] + dir[0] * t), r3(p[1] + dir[1] * t), r3(p[2] + dir[2] * t)]);
    const faces = [[...Array(k).keys()], [...Array(k).keys()].map((i) => k + i)];
    for (let i = 0; i < k; i++) faces.push([i, (i + 1) % k, k + ((i + 1) % k), k + i]);
    const cos = Math.abs(n[0] * dir[0] + n[1] * dir[1] + n[2] * dir[2]);
    out.push({ pts: [...P.map((p) => [...p]), ...Q], faces, volume: polyArea(P) * t * cos, kind: f.g === "wall" ? "gable" : f.g });
  }
  return out;
}

/** Alle legemer i STEP: væggenes kasser + gulv- og tagplader, i samme form ({pts, faces, volume, kind}). */
export function stepSolids(m) {
  return [...wallBoxes(m).map((b) => ({ pts: b.corners, faces: BOX_FACES, volume: b.volume, kind: "wall" })), ...plateSolids(m)];
}

export function toSTEP(m, meta = {}) {
  const { vertices: V, faces: F } = mesh3d(m);
  let id = 1;
  const lines = [];
  const E = (body) => { const n = id++; lines.push(`#${n}=${body};`); return n; };
  const R = stepReal, S = stepString, list = (xs) => `(${xs.map((n) => "#" + n).join(",")})`;
  const pt = (p) => E(`CARTESIAN_POINT('',(${p.map(R).join(",")}))`);
  const dir = (d) => E(`DIRECTION('',(${d.map(R).join(",")}))`);

  // enheder og kontekst (mm, radianer, steradianer; usikkerhed 0,001 mm)
  const mmU = E("(LENGTH_UNIT()NAMED_UNIT(*)SI_UNIT(.MILLI.,.METRE.))");
  const radU = E("(NAMED_UNIT(*)PLANE_ANGLE_UNIT()SI_UNIT($,.RADIAN.))");
  const srU = E("(NAMED_UNIT(*)SI_UNIT($,.STERADIAN.)SOLID_ANGLE_UNIT())");
  const unc = E(`UNCERTAINTY_MEASURE_WITH_UNIT(LENGTH_MEASURE(1.E-03),#${mmU},'distance_accuracy_value','')`);
  const ctx = E(`(GEOMETRIC_REPRESENTATION_CONTEXT(3)GLOBAL_UNCERTAINTY_ASSIGNED_CONTEXT((#${unc}))` +
    `GLOBAL_UNIT_ASSIGNED_CONTEXT((#${mmU},#${radU},#${srU}))REPRESENTATION_CONTEXT('',''))`);

  // flader
  const faces = [], ptIds = new Map();
  const vid = (i) => { if (!ptIds.has(i)) ptIds.set(i, pt(V[i])); return ptIds.get(i); };
  // én plan flade (POLY_LOOP på et PLANE) ud fra punkt-id'er og koordinater; null, hvis den er udartet
  const planeFace = (ids, P) => {
    const n = faceNormal(P);
    if (!n) return null;
    let rx = [P[1][0] - P[0][0], P[1][1] - P[0][1], P[1][2] - P[0][2]];
    const d = rx[0] * n[0] + rx[1] * n[1] + rx[2] * n[2];                   // gør referenceretningen vinkelret på normalen
    rx = [rx[0] - d * n[0], rx[1] - d * n[1], rx[2] - d * n[2]];
    const L = Math.hypot(...rx);
    if (L < 1e-9) return null;
    rx = rx.map((v) => v / L);
    const loop = E(`POLY_LOOP('',${list(ids)})`);
    const bound = E(`FACE_OUTER_BOUND('',#${loop},.T.)`);
    const ax = E(`AXIS2_PLACEMENT_3D('',#${pt(P[0])},#${dir(n)},#${dir(rx)})`);
    const plane = E(`PLANE('',#${ax})`);
    return E(`FACE_SURFACE('',(#${bound}),#${plane},.T.)`);
  };
  // Vægge, gulv og tag som massive legemer (FACETED_BREP: lukkede skaller af plane flader)
  const breps = [];
  for (const so of stepSolids(m)) {
    const ids = so.pts.map(pt), n0 = so.pts.length;
    const c = so.pts.reduce((a, p) => [a[0] + p[0] / n0, a[1] + p[1] / n0, a[2] + p[2] / n0], [0, 0, 0]);
    const fs = [];
    for (const f of so.faces) {
      let k = f, P = k.map((i) => so.pts[i]);
      const n = faceNormal(P), mid = P.reduce((a, p) => [a[0] + p[0] / P.length, a[1] + p[1] / P.length, a[2] + p[2] / P.length], [0, 0, 0]);
      if (n && (mid[0] - c[0]) * n[0] + (mid[1] - c[1]) * n[1] + (mid[2] - c[2]) * n[2] < 0) { k = [...k].reverse(); P = k.map((i) => so.pts[i]); }
      const id = planeFace(k.map((i) => ids[i]), P);
      if (id) fs.push(id);
    }
    if (fs.length === so.faces.length) breps.push(E(`FACETED_BREP('',#${E(`CLOSED_SHELL('',${list(fs)})`)})`));
  }
  // Det, der ikke er blevet til legemer (fx en model uden vægge), skrives som flader som før
  if (!breps.length) for (const f of F) {
    const idx = (f.v || []).filter((i, k, a) => V[i] && a.indexOf(i) === k);
    if (idx.length < 3) continue;
    const id = planeFace(idx.map(vid), idx.map((i) => V[i]));
    if (id) faces.push(id);
  }
  const name = S(meta.name || "Jarvis-model");
  const origin = E(`AXIS2_PLACEMENT_3D('',#${pt([0, 0, 0])},#${dir([0, 0, 1])},#${dir([1, 0, 0])})`);
  const sr = E(`SHAPE_REPRESENTATION(${name},(#${origin}),#${ctx})`);
  if (faces.length) {
    const shell = E(`OPEN_SHELL('',${list(faces)})`);
    const sbsm = E(`SHELL_BASED_SURFACE_MODEL('',(#${shell}))`);
    const msr = E(`MANIFOLD_SURFACE_SHAPE_REPRESENTATION(${name},(#${origin},#${sbsm}),#${ctx})`);
    E(`SHAPE_REPRESENTATION_RELATIONSHIP('','',#${sr},#${msr})`);
  }
  if (breps.length) {
    const fbsr = E(`FACETED_BREP_SHAPE_REPRESENTATION(${name},(#${origin},${breps.map((n) => "#" + n).join(",")}),#${ctx})`);
    E(`SHAPE_REPRESENTATION_RELATIONSHIP('','',#${sr},#${fbsr})`);
  }

  // produktstruktur (AP214)
  const appCtx = E("APPLICATION_CONTEXT('core data for automotive mechanical design processes')");
  E(`APPLICATION_PROTOCOL_DEFINITION('international standard','automotive_design',2000,#${appCtx})`);
  const prodCtx = E(`PRODUCT_CONTEXT('',#${appCtx},'mechanical')`);
  const prod = E(`PRODUCT(${name},${name},'',(#${prodCtx}))`);
  E(`PRODUCT_RELATED_PRODUCT_CATEGORY('part',$,(#${prod}))`);
  const form = E(`PRODUCT_DEFINITION_FORMATION('','',#${prod})`);
  const defCtx = E(`PRODUCT_DEFINITION_CONTEXT('part definition',#${appCtx},'design')`);
  const def = E(`PRODUCT_DEFINITION('design','',#${form},#${defCtx})`);
  const pds = E(`PRODUCT_DEFINITION_SHAPE('','',#${def})`);
  E(`SHAPE_DEFINITION_REPRESENTATION(#${pds},#${sr})`);

  const stamp = new Date().toISOString().slice(0, 19);
  const fname = String(meta.name || "model").replace(/[^A-Za-z0-9 _-]/g, "_").slice(0, 60) + ".step";
  const header = `ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION(('Jarvis CAD model'),'2;1');\n` +
    `FILE_NAME(${S(fname)},'${stamp}',(${S(meta.author || "")}),(${S("Jarvis")}),'Jarvis CAD 2.0','Jarvis','');\n` +
    `FILE_SCHEMA(('AUTOMOTIVE_DESIGN { 1 0 10303 214 1 1 1 1 }'));\nENDSEC;\nDATA;\n`;
  return header + lines.join("\n") + "\nENDSEC;\nEND-ISO-10303-21;\n";
}

// ---------------- IFC4 (ISO 10303-21) ----------------
// Skrevet efter IFC4 ADD2 TC1 og valideret i tests/ifc.test.js: korrekte attributantal, REAL med decimalpunktum,
// 2D-punkter i 2D-placeringer, ASCII-kodning af tekst (\X2\), gyldige 128-bit GlobalId'er, og vægåbninger
// som IfcOpeningElement (IfcRelVoidsElement) udfyldt af IfcWindow/IfcDoor (IfcRelFillsElement).
const ref = (n) => `#${n}`;
/** STEP-REAL: altid med decimalpunktum (3 → "3.", 0.25 → "0.25"). */
export function stepReal(v) {
  const x = Math.abs(v) < 1e-12 ? 0 : v;
  const s = x.toFixed(6).replace(/0+$/, "");
  return s.endsWith(".") ? s : s.includes(".") ? s : s + ".";
}
/** STEP-streng: '' for ', \\ for \, og alt uden for ASCII som \X2\HHHH\X0\. */
export function stepString(s) {
  let out = "", run = "";
  const flush = () => { if (run) { out += "\\X2\\" + run + "\\X0\\"; run = ""; } };
  for (const ch of String(s ?? "")) {
    const c = ch.codePointAt(0);
    if (c >= 32 && c <= 126) { flush(); out += ch === "'" ? "''" : ch === "\\" ? "\\\\" : ch; }
    else if (c <= 0xffff) run += c.toString(16).toUpperCase().padStart(4, "0");
    else { const h = c - 0x10000; run += (0xd800 + (h >> 10)).toString(16).toUpperCase() + (0xdc00 + (h & 0x3ff)).toString(16).toUpperCase(); }
  }
  flush();
  return `'${out}'`;
}
const GUID_ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$";
/** 128 tilfældige bit kodet som IFC-GlobalId (22 tegn; første tegn bærer kun 2 bit og er derfor 0–3). */
export function ifcGuid() {
  const b = new Uint8Array(16);
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(b); else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80; // UUID v4
  let n = 0n; for (const x of b) n = (n << 8n) | BigInt(x);
  let s = ""; for (let i = 0; i < 22; i++) { s = GUID_ALPHABET[Number(n % 64n)] + s; n /= 64n; }
  return s;
}

export function toIFC(m, meta = {}) {
  let id = 1;
  const lines = [];
  const E = (type, ...args) => { const n = id++; lines.push(`#${n}=${type}(${args.join(",")});`); return n; };
  const R = stepReal, mm = (v) => stepReal(v / 1000), S = stepString;
  const tuple = (...v) => `(${v.map(R).join(",")})`;
  const p3 = (x, y, z) => E("IFCCARTESIANPOINT", tuple(x, y, z));   // meter
  const p2 = (x, y) => E("IFCCARTESIANPOINT", tuple(x, y));
  const d3 = (x, y, z) => E("IFCDIRECTION", tuple(x, y, z));
  const d2 = (x, y) => E("IFCDIRECTION", tuple(x, y));
  const guid = () => `'${ifcGuid()}'`;
  const now = new Date();

  // Fælles geometri
  const origin = p3(0, 0, 0), zAx = d3(0, 0, 1), xAx = d3(1, 0, 0);
  const ax3 = (loc = origin, ref_ = xAx) => E("IFCAXIS2PLACEMENT3D", ref(loc), ref(zAx), ref(ref_));
  const origin2 = p2(0, 0), x2 = d2(1, 0);
  const ax2 = (loc = origin2) => E("IFCAXIS2PLACEMENT2D", ref(loc), ref(x2));
  const localPlacement = (rel, axis) => E("IFCLOCALPLACEMENT", rel ? ref(rel) : "$", ref(axis));

  // Ejer, enheder, kontekst
  const person = E("IFCPERSON", "$", S(meta.author || "Bruger"), "$", "$", "$", "$", "$", "$");
  const org = E("IFCORGANIZATION", "$", S("Jarvis"), "$", "$", "$");
  const pando = E("IFCPERSONANDORGANIZATION", ref(person), ref(org), "$");
  const app = E("IFCAPPLICATION", ref(org), S("2.0"), S("Jarvis CAD"), S("JARVIS"));
  const ts = Math.floor(now.getTime() / 1000);
  const owner = E("IFCOWNERHISTORY", ref(pando), ref(app), "$", ".ADDED.", String(ts), ref(pando), ref(app), String(ts));
  const units = E("IFCUNITASSIGNMENT", `(${[
    E("IFCSIUNIT", "*", ".LENGTHUNIT.", "$", ".METRE."), E("IFCSIUNIT", "*", ".AREAUNIT.", "$", ".SQUARE_METRE."),
    E("IFCSIUNIT", "*", ".VOLUMEUNIT.", "$", ".CUBIC_METRE."), E("IFCSIUNIT", "*", ".PLANEANGLEUNIT.", "$", ".RADIAN."),
  ].map(ref).join(",")})`);
  const ctx = E("IFCGEOMETRICREPRESENTATIONCONTEXT", "$", S("Model"), "3", "1.E-05", ref(ax3()), "$");
  const body = E("IFCGEOMETRICREPRESENTATIONSUBCONTEXT", S("Body"), S("Model"), "*", "*", "*", "*", ref(ctx), "$", ".MODEL_VIEW.", "$");

  // Rumlig struktur
  const proj = E("IFCPROJECT", guid(), ref(owner), S(meta.name || "Jarvis-projekt"), "$", "$", "$", "$", `(${ref(ctx)})`, ref(units));
  const sitePl = localPlacement(null, ax3());
  const site = E("IFCSITE", guid(), ref(owner), S("Grund"), "$", "$", ref(sitePl), "$", "$", ".ELEMENT.", "$", "$", "$", "$", "$");
  const bldgPl = localPlacement(sitePl, ax3());
  const bldg = E("IFCBUILDING", guid(), ref(owner), S(meta.name || "Bygning"), "$", "$", ref(bldgPl), "$", "$", ".ELEMENT.", "$", "$", "$");
  const storeyPl = localPlacement(bldgPl, ax3());
  const storey = E("IFCBUILDINGSTOREY", guid(), ref(owner), S("Stueplan"), "$", "$", ref(storeyPl), "$", "$", ".ELEMENT.", R(0));
  E("IFCRELAGGREGATES", guid(), ref(owner), "$", "$", ref(proj), `(${ref(site)})`);
  E("IFCRELAGGREGATES", guid(), ref(owner), "$", "$", ref(site), `(${ref(bldg)})`);
  E("IFCRELAGGREGATES", guid(), ref(owner), "$", "$", ref(bldg), `(${ref(storey)})`);

  /** Ekstruderet rektangel: profilens midte i (cx, cy) i lokale XY, ekstruderet op langs Z. Mål i meter. */
  const box = (cx, cy, xdim, ydim, depth) => {
    const prof = E("IFCRECTANGLEPROFILEDEF", ".AREA.", "$", ref(ax2(p2(cx, cy))), R(xdim), R(ydim));
    const solid = E("IFCEXTRUDEDAREASOLID", ref(prof), ref(ax3()), ref(zAx), R(depth));
    const shape = E("IFCSHAPEREPRESENTATION", ref(body), S("Body"), S("SweptSolid"), `(${ref(solid)})`);
    return E("IFCPRODUCTDEFINITIONSHAPE", "$", "$", `(${ref(shape)})`);
  };

  const contained = [];
  const H = (m.wallHeight || 2600) / 1000;
  for (const w of m.walls || []) {
    const g = wallGeom(w);
    const t = (w.thickness || (w.type === "ext" ? 300 : 108)) / 1000, len = g.len / 1000;
    // Væggens lokale system: origo i startpunktet, X langs væggen, Y på tværs, Z op
    const wallPl = localPlacement(storeyPl, ax3(p3(w.x1 / 1000, w.y1 / 1000, 0), d3(g.ux, g.uy, 0)));
    const ext = w.type === "ext";
    const wall = E("IFCWALL", guid(), ref(owner), S(ext ? "Ydervæg" : "Indervæg"), "$", "$", ref(wallPl), ref(box(len / 2, 0, len, t, H)), "$", ext ? ".SOLIDWALL." : ".PARTITIONING.");
    contained.push(wall);

    for (const o of w.openings || []) {
      const ow = (o.width || 900) / 1000, oh = (o.height || 2100) / 1000, sill = (o.sill || 0) / 1000;
      const isDoor = o.type === "door";
      // Åbningen skærer gennem hele vægtykkelsen (+2 cm på hver side, så snittet er rent)
      const openPl = localPlacement(wallPl, ax3(p3(o.pos / 1000, 0, sill)));
      const opening = E("IFCOPENINGELEMENT", guid(), ref(owner), S(isDoor ? "Døråbning" : "Vinduesåbning"), "$", "$", ref(openPl), ref(box(0, 0, ow, t + 0.04, oh)), "$", ".OPENING.");
      E("IFCRELVOIDSELEMENT", guid(), ref(owner), "$", "$", ref(wall), ref(opening));
      // Selve vinduet/døren: et panel midt i væggen, placeret i åbningen
      const fillPl = localPlacement(openPl, ax3());
      const depth = Math.min(isDoor ? 0.05 : 0.07, t);
      const fill = isDoor
        ? E("IFCDOOR", guid(), ref(owner), S("Dør"), "$", "$", ref(fillPl), ref(box(0, 0, ow, depth, oh)), "$", R(oh), R(ow), ".DOOR.", ".SINGLE_SWING_LEFT.", "$")
        : E("IFCWINDOW", guid(), ref(owner), S("Vindue"), "$", "$", ref(fillPl), ref(box(0, 0, ow, depth, oh)), "$", R(oh), R(ow), ".WINDOW.", ".SINGLE_PANEL.", "$");
      E("IFCRELFILLSELEMENT", guid(), ref(owner), "$", "$", ref(opening), ref(fill));
      contained.push(fill);
    }
  }

  if (m.slab !== false && m.walls?.length) {
    const b = bounds(m);
    const slabPl = localPlacement(storeyPl, ax3(p3(0, 0, -0.1)));
    contained.push(E("IFCSLAB", guid(), ref(owner), S("Terrændæk"), "$", "$", ref(slabPl), ref(box((b.minX + b.maxX) / 2000, (b.minY + b.maxY) / 2000, b.w / 1000, b.d / 1000, 0.1)), "$", ".FLOOR."));
  }
  if (contained.length) E("IFCRELCONTAINEDINSPATIALSTRUCTURE", guid(), ref(owner), "$", "$", `(${contained.map(ref).join(",")})`, ref(storey));

  const stamp = now.toISOString().slice(0, 19);
  const fname = String(meta.name || "model").replace(/[^A-Za-z0-9 _-]/g, "_").slice(0, 60) + ".ifc";
  const header = `ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION(('ViewDefinition [DesignTransferView_V1.0]'),'2;1');\n` +
    `FILE_NAME(${S(fname)},'${stamp}',(${S(meta.author || "")}),(${S("Jarvis")}),'Jarvis CAD 2.0','Jarvis','');\n` +
    `FILE_SCHEMA(('IFC4'));\nENDSEC;\nDATA;\n`;
  return header + lines.join("\n") + "\nENDSEC;\nEND-ISO-10303-21;\n";
}

export function demoHouse() {
  const W = 10000, D = 8000, t = 300, ti = 108, H = 2600;
  return {
    units: "mm", wallHeight: H,
    walls: [
      { x1: 0, y1: 0, x2: W, y2: 0, thickness: t, type: "ext", openings: [{ pos: 2000, width: 1200, height: 1300, sill: 900, type: "window" }, { pos: 5000, width: 1000, height: 2100, sill: 0, type: "door" }, { pos: 8000, width: 1200, height: 1300, sill: 900, type: "window" }] },
      { x1: W, y1: 0, x2: W, y2: D, thickness: t, type: "ext", openings: [{ pos: 4000, width: 1500, height: 1300, sill: 900, type: "window" }] },
      { x1: W, y1: D, x2: 0, y2: D, thickness: t, type: "ext", openings: [{ pos: 3000, width: 1200, height: 1300, sill: 900, type: "window" }] },
      { x1: 0, y1: D, x2: 0, y2: 0, thickness: t, type: "ext", openings: [] },
      { x1: 4000, y1: 0, x2: 4000, y2: 5000, thickness: ti, type: "int", openings: [{ pos: 3500, width: 900, height: 2100, sill: 0, type: "door" }] },
      { x1: 4000, y1: 5000, x2: W, y2: 5000, thickness: ti, type: "int", openings: [{ pos: 2500, width: 900, height: 2100, sill: 0, type: "door" }] },
    ],
    roof: { type: "gable", pitch: 35, overhang: 500 }, slab: true,
    labels: [{ x: 2000, y: 2500, text: "Stue" }, { x: 7000, y: 2500, text: "Vaerelse" }, { x: 7000, y: 6500, text: "Koekken" }, { x: 2000, y: 6500, text: "Bad" }],
  };
}
