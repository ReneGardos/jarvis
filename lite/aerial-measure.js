// Måling på luftfotoet: hvilken vej taget vender (rygning), tagform, og hvad de enkelte bygninger på grunden er
// (del af huset, garage, carport, udhus/skur …). Analysen er deterministisk (pixels og geometri) – ingen AI nødvendig.
// Rene funktioner øverst; browser-delen (canvas) nederst.
import { frameOf, orthogonalize, rectangles } from "./footprint.js";

const mean = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0);
const area = (p) => Math.abs(p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0)) / 2;
const centroid = (p) => p.reduce((q, a) => [q[0] + a[0] / p.length, q[1] + a[1] / p.length], [0, 0]);

/**
 * Tagets retning i ét rektangel. get(u, v) giver lysstyrken 0..1 i rektanglets egne koordinater (u langs x, v langs y, 0..1).
 * Tre målinger: (1) lysforskel mellem de to tagflader, (2) et skarpt spring midt på (rygningen), (3) retningen af tagstensrækkerne.
 * Returnerer { ridge: "x"|"y", type: "gable"|"hip"|"flat", conf: 0..1, maal: {...} }.
 */
export function analyzeRoofPatch(get, { n = 36, inset = 0.1, longAxis = "x" } = {}) {
  const L = [];
  for (let j = 0; j < n; j++) { const row = []; for (let i = 0; i < n; i++) row.push(get(inset + ((1 - 2 * inset) * (i + 0.5)) / n, inset + ((1 - 2 * inset) * (j + 0.5)) / n)); L.push(row); }
  const all = L.flat(), mu = mean(all) || 0.5;
  // (1) halvdele: forskel på tværs af y (flader vender ±y ⇒ rygning langs x) og på tværs af x
  const half = n / 2;
  const cX = Math.abs(mean(L.slice(0, half).flat()) - mean(L.slice(half).flat())) / mu;
  const cY = Math.abs(mean(L.flatMap((r) => r.slice(0, half))) - mean(L.flatMap((r) => r.slice(half)))) / mu;
  // (2) spring midt på profilet
  const profV = L.map((r) => mean(r)), profU = L[0].map((_, i) => mean(L.map((r) => r[i])));
  const step = (p) => { let best = 0; for (let k = Math.floor(n * 0.3); k < Math.ceil(n * 0.7); k++) { const a = mean(p.slice(Math.max(0, k - 4), k)), b = mean(p.slice(k, k + 4)); best = Math.max(best, Math.abs(a - b)); } return best / mu; };
  const sX = step(profV), sY = step(profU);
  // (3) tekstur: tagstensrækker ligger parallelt med rygningen ⇒ gradienterne går på tværs af den
  let ex = 0, ey = 0;
  for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) { const gx = L[j][i + 1] - L[j][i - 1], gy = L[j + 1][i] - L[j - 1][i]; ex += gx * gx; ey += gy * gy; }
  const tex = (ey - ex) / (ey + ex || 1); // > 0 ⇒ linjer langs x ⇒ rygning langs x
  const scoreX = 2 * cX + 1.5 * sX + 0.35 * Math.max(0, tex), scoreY = 2 * cY + 1.5 * sY + 0.35 * Math.max(0, -tex);
  const maal = { kontrastX: r2(cX), kontrastY: r2(cY), springX: r2(sX), springY: r2(sY), tekstur: r2(tex), lys: r2(mu) };
  const both = Math.min(cX + sX, cY + sY), strong = Math.max(cX + sX, cY + sY);
  if (strong < 0.06 && Math.abs(tex) < 0.12) return { ridge: longAxis, type: "flat", conf: r2(0.5 + (0.06 - strong) * 4), maal };
  if (both > 0.08 && strong / (both || 1) < 1.45) return { ridge: longAxis, type: "hip", conf: r2(Math.min(0.85, 0.4 + both * 2)), maal };
  const ridge = Math.abs(scoreX - scoreY) < 0.02 ? longAxis : scoreX > scoreY ? "x" : "y";
  const conf = Math.min(0.95, 0.35 + Math.abs(scoreX - scoreY) * 2.2 + (ridge === longAxis ? 0.1 : 0));
  return { ridge, type: "gable", conf: r2(conf), maal };
}
const r2 = (v) => Math.round(v * 100) / 100;

/** Korteste afstand mellem to polygoner (m). Ren funktion. */
export function polyDist(a, b) {
  const seg = (p, q, r) => { const dx = r[0] - q[0], dy = r[1] - q[1], L = dx * dx + dy * dy, t = L ? Math.max(0, Math.min(1, ((p[0] - q[0]) * dx + (p[1] - q[1]) * dy) / L)) : 0; return Math.hypot(p[0] - q[0] - t * dx, p[1] - q[1] - t * dy); };
  let d = Infinity;
  for (const [P, Q] of [[a, b], [b, a]]) for (const p of P) for (let i = 0; i < Q.length; i++) d = Math.min(d, seg(p, Q[i], Q[(i + 1) % Q.length]));
  return d;
}

/** Ydre mål (længde × bredde) af et omrids i dets egen hovedretning (m). */
export function dimsOf(ring) {
  const f = frameOf(ring), loc = ring.map(f.fwd), xs = loc.map((p) => p[0] / 1000), ys = loc.map((p) => p[1] / 1000);
  const a = Math.max(...xs) - Math.min(...xs), b = Math.max(...ys) - Math.min(...ys);
  return { l: r1(Math.max(a, b)), b: r1(Math.min(a, b)) };
}
const r1 = (v) => Math.round(v * 10) / 10;

export const PART_TYPES = ["Del af huset", "Garage", "Carport", "Udhus/skur", "Drivhus", "Anneks", "Overdækning", "Naboens / ignorér"];

/**
 * Hvad er de enkelte bygninger? Måler areal, mål, afstand til huset, om de er bygget sammen med huset, og matcher med BBR.
 * d = dossier (fodaftryk.hus/udhuse i UTM, bygninger fra BBR). look = valgfri [{ lys, groen, blaa }] pr. udhus fra luftfotoet.
 * Returnerer [{ i, type, areal, l, b, afstand, sammenbygget, bbr, sikkerhed, grunde[] }].
 */
export function classifyParts(d, look = []) {
  const hus = d?.fodaftryk?.hus?.ring, parts = d?.fodaftryk?.udhuse || [];
  if (!hus) return [];
  const all = d.bygninger || [], others = all.filter((b) => !/enfamilie|bolig|beboelse|parcel|række|dobbelt|stuehus/i.test(b.anvendelse || ""));
  const bbr = (others.length || all.length < 2 ? others : all.slice(1)).map((b) => ({ ...b, used: false }));
  // Husets eget areal i grundplan: BBR's bebyggede areal, ellers boligareal pr. etage (BBR eller Boligsiden)
  const hb = all.find((b) => (b.bolig_m2 || 0) > 0) || (others.length < all.length ? all.find((b) => !others.includes(b)) : null) || {}, et = Math.max(1, Math.round(hb.etager || 1));
  const husNeed = hb.bebygget_m2 || ((hb.bolig_m2 || d.salg?.adresse?.boligareal || 0) / et) || 0, husA = area(hus);
  // BBR-bygninger fordeles på de målte bygninger: bedste areal-match først (grådigt)
  const pairs = [];
  parts.forEach((u, i) => bbr.forEach((x, k) => { if (x.bebygget_m2) { const A = u.areal || area(u.ring), dA = Math.abs(x.bebygget_m2 - A); if (dA <= Math.max(6, A * 0.3)) pairs.push({ i, k, dA }); } }));
  const hitOf = new Map(), usedK = new Set();
  for (const p of pairs.sort((a, b) => a.dA - b.dA)) if (!hitOf.has(p.i) && !usedK.has(p.k)) { hitOf.set(p.i, bbr[p.k]); usedK.add(p.k); }
  return parts.map((u, i) => {
    const ring = u.ring, A = u.areal || Math.round(area(ring)), { l, b } = dimsOf(ring), dist = r1(polyDist(hus, ring)), touching = dist < 0.6, g = [], lk = look[i] || {};
    let type = null, conf = 0.5;
    const bbrHit = hitOf.get(i) || null;
    if (bbrHit) { g.push(`BBR: ${bbrHit.anvendelse} ${bbrHit.bebygget_m2} m² (målt ${A} m²)`); }
    // Kun rigtige kilder tæller: BBR, eller OSM's bygningstype (ikke backendens størrelses-gæt)
    const OSM = { garage: "garage", garages: "garage", carport: "carport", shed: "skur", greenhouse: "drivhus", hut: "skur", roof: "overdækning" };
    const bt = String(bbrHit?.anvendelse || OSM[u.osm_type] || "").toLowerCase();
    if (!bbrHit && OSM[u.osm_type]) g.push(`OpenStreetMap: ${OSM[u.osm_type]}`);
    if (dist > 25) { type = "Naboens / ignorér"; conf = 0.6; g.push(`${dist} m fra huset – ligger sandsynligvis på naboens grund`); }
    else if (/drivhus/.test(bt)) { type = "Drivhus"; conf = 0.85; }
    else if (/carport/.test(bt)) { type = "Carport"; conf = 0.85; }
    else if (/garage/.test(bt)) { type = "Garage"; conf = 0.85; }
    else if (/anneks|fritids|gæstehus/.test(bt)) { type = "Anneks"; conf = 0.8; }
    else if (/udhus|skur|redskab/.test(bt)) { type = "Udhus/skur"; conf = 0.8; }
    else if (/overdæk/.test(bt)) { type = "Overdækning"; conf = 0.8; }
    else if (touching && A >= 6) {
      // Bygget sammen med huset: kun en del af huset, når husets eget areal (BBR/boligareal) først passer, når den regnes med. Ellers er det et skur eller en garage op ad huset.
      if (husNeed && husA < husNeed * 0.95 && husA + A <= husNeed * 1.12 && Math.abs(husA + A - husNeed) < Math.abs(husA - husNeed)) { type = "Del af huset"; conf = 0.6; g.push(`Bygget sammen med huset, og husets areal (${Math.round(husNeed)} m²) passer kun, når den regnes med`); }
      else { type = A > 15 && b >= 2.5 && l >= 5 ? "Garage" : "Udhus/skur"; conf = husNeed ? 0.6 : 0.45; g.push(husNeed ? `Bygget op ad huset, men husets areal (${Math.round(husNeed)} m²) passer uden den` : "Bygget op ad huset – regnes som skur, ikke som en del af boligen"); }
    }
    else if (b >= 2.6 && b <= 4.2 && l >= 5 && l <= 8) { type = lk.lys > 0.6 ? "Carport" : "Garage"; conf = 0.55; g.push(`Målene ${l} × ${b} m passer til en ${type.toLowerCase()}`); }
    else if (b >= 5 && l >= 5.5 && A <= 60) { type = "Garage"; conf = 0.45; g.push(`Målene ${l} × ${b} m passer til en dobbeltgarage`); }
    else if (lk.lys > 0.82 && A < 20 && (lk.blaa > 0.02 || lk.groen > 0.04)) { type = "Drivhus"; conf = 0.5; g.push("Meget lyst/gennemsigtigt tag"); }
    else if (A < 25) { type = "Udhus/skur"; conf = A < 12 ? 0.65 : 0.5; g.push(`Lille bygning (${A} m²)`); }
    else { type = A > 60 ? "Anneks" : "Udhus/skur"; conf = 0.35; }
    if (touching && !g.includes("Bygget sammen med huset")) g.push("Bygget sammen med huset");
    return { i, type, areal: A, l, b, afstand: dist, sammenbygget: touching, bbr: bbrHit ? { anvendelse: bbrHit.anvendelse, m2: bbrHit.bebygget_m2 } : null, sikkerhed: r2(conf), grunde: g };
  });
}

/** Saml husets omrids med "del af huset"-bygninger (retvinklet union i husets egen retning). Ren funktion, UTM. */
export function unionRings(rings) {
  if (rings.length < 2) return rings[0];
  const f = frameOf(rings[0]), loc = rings.map((r) => r.map(f.fwd).map(([x, y]) => [Math.round(x / 100) * 100, Math.round(y / 100) * 100]));
  // celler på et gitter af alle x/y-værdier; en celle er "inde", hvis dens midte ligger i en af polygonerne
  const inside = (x, y, p) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const [xi, yi] = p[i], [xj, yj] = p[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };
  // ret polygonerne op til akserne (bounding-boks pr. kant-retning er nok til små skæve udhuse)
  const ortho = loc.map((p) => { const xs = p.map((q) => q[0]), ys = p.map((q) => q[1]); return p.length === 4 ? [[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)], [Math.min(...xs), Math.max(...ys)]] : p; });
  const xs = [...new Set(ortho.flat().map((p) => p[0]))].sort((a, b) => a - b), ys = [...new Set(ortho.flat().map((p) => p[1]))].sort((a, b) => a - b);
  const W = xs.length - 1, H = ys.length - 1, cell = (i, j) => i >= 0 && j >= 0 && i < W && j < H && ortho.some((p) => inside((xs[i] + xs[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2, p));
  // kanter mellem inde/ude-celler, orienteret mod uret, kædes sammen til den største ring
  const edges = new Map(), key = (p) => p.join(",");
  const add = (a, b) => edges.set(key(a), b);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    if (!cell(i, j)) continue;
    if (!cell(i, j - 1)) add([xs[i], ys[j]], [xs[i + 1], ys[j]]);
    if (!cell(i + 1, j)) add([xs[i + 1], ys[j]], [xs[i + 1], ys[j + 1]]);
    if (!cell(i, j + 1)) add([xs[i + 1], ys[j + 1]], [xs[i], ys[j + 1]]);
    if (!cell(i - 1, j)) add([xs[i], ys[j + 1]], [xs[i], ys[j]]);
  }
  const rings2 = [], seen = new Set();
  for (const [k0] of edges) {
    if (seen.has(k0)) continue;
    const ring = []; let k = k0, guard = 0;
    while (!seen.has(k) && guard++ < 4000) { seen.add(k); const p = k.split(",").map(Number); ring.push(p); const nx = edges.get(k); if (!nx) break; k = key(nx); }
    // fjern punkter på lige linjer
    const clean = ring.filter((p, i) => { const a = ring[(i - 1 + ring.length) % ring.length], b = ring[(i + 1) % ring.length]; return !((a[0] === p[0] && p[0] === b[0]) || (a[1] === p[1] && p[1] === b[1])); });
    if (clean.length >= 4) rings2.push(clean);
  }
  const best = rings2.sort((a, b) => area(b) - area(a))[0];
  return best ? best.map(f.back) : rings[0];
}

// ---------------- Browser: pixels fra luftfotoet ----------------

/** Indlæs luftfotoet og returnér en sampler: lys(X, Y) og farve(X, Y) i UTM (m). */
export async function aerialSampler(air) {
  const S = air.size || 768, c = document.createElement("canvas"); c.width = S; c.height = S; const g = c.getContext("2d", { willReadFrequently: true });
  const im = new Image(); await new Promise((ok, no) => { im.onload = ok; im.onerror = () => no(new Error("Luftfotoet kunne ikke læses")); im.src = air.data; });
  g.drawImage(im, 0, 0, S, S);
  const px = g.getImageData(0, 0, S, S).data, [x0, , x1, y1] = air.bbox, k = (x1 - x0) / S;
  const rgb = (X, Y) => { const i = Math.round((X - x0) / k), j = Math.round((y1 - Y) / k); if (i < 0 || j < 0 || i >= S || j >= S) return null; const o = (j * S + i) * 4; return [px[o] / 255, px[o + 1] / 255, px[o + 2] / 255]; };
  const lys = (X, Y) => { const p = rgb(X, Y); return p ? 0.299 * p[0] + 0.587 * p[1] + 0.114 * p[2] : 0.5; };
  return { rgb, lys };
}

/** Lokale mm (model) → UTM (m) via modellens frame. */
export function localToUtm(f, [x, y]) {
  const u = (x + (f.sx || 0)) / 1000, v = (y + (f.sy || 0)) / 1000, c = Math.cos(f.theta), s = Math.sin(f.theta);
  return [f.cx + u * c - v * s, f.cy + u * s + v * c];
}

/**
 * Mål taget for hver bygningsdel i modellen (roofParts eller hele huset) og bygningernes udseende.
 * Returnerer { tag: [{ ridge, type, conf, maal }], look: [{ lys, groen, blaa }] }.
 */
export async function measureAerial(d, m) {
  if (!d?._air?.bbox || !m?.site?.frame) return null;
  const S = await aerialSampler(d._air), f = m.site.frame;
  const ext = (m.walls || []).filter((w) => w.type !== "int" && w.phase !== "ny");
  const xs = ext.flatMap((w) => [w.x1, w.x2]), ys = ext.flatMap((w) => [w.y1, w.y2]);
  const rects = m.roofParts?.length ? m.roofParts : [{ x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) }];
  const tag = rects.map((r) => {
    const get = (u, v) => S.lys(...localToUtm(f, [r.x0 + (r.x1 - r.x0) * u, r.y0 + (r.y1 - r.y0) * v]));
    return analyzeRoofPatch(get, { longAxis: r.x1 - r.x0 >= r.y1 - r.y0 ? "x" : "y" });
  });
  const look = (d.fodaftryk?.udhuse || []).map((u) => {
    const c = centroid(u.ring), pts = u.ring.map((p) => [c[0] + (p[0] - c[0]) * 0.6, c[1] + (p[1] - c[1]) * 0.6]).concat([c]);
    const cols = pts.map((p) => S.rgb(...p)).filter(Boolean); if (!cols.length) return {};
    const r = mean(cols.map((q) => q[0])), g = mean(cols.map((q) => q[1])), b = mean(cols.map((q) => q[2]));
    return { lys: r2(0.299 * r + 0.587 * g + 0.114 * b), groen: r2(g - (r + b) / 2), blaa: r2(b - (r + g) / 2) };
  });
  // Rygningens linje pr. del (UTM) – til at vise på luftfotoet
  const lines = rects.map((r, i) => {
    const t = tag[i], cx = (r.x0 + r.x1) / 2, cy = (r.y0 + r.y1) / 2, hw = (r.x1 - r.x0) / 2, hd = (r.y1 - r.y0) / 2;
    if (t.type === "flat") return null;
    const k = t.type === "hip" ? 1 - Math.min(hw, hd) / Math.max(hw, hd) : 1;
    const a = t.ridge === "x" ? [cx - hw * k, cy] : [cx, cy - hd * k], b = t.ridge === "x" ? [cx + hw * k, cy] : [cx, cy + hd * k];
    return [localToUtm(f, a), localToUtm(f, b)];
  });
  return { tag, look, lines };
}

/** Mål det hele for et dossier: byg en midlertidig model, mål tag og bygninger, gem på d.tagMaal. houseFn = houseFromDossier. */
export async function measureDossier(d, houseFn) {
  if (!d?._air?.bbox) return null;
  const tmp = houseFn({ ...d, tagMaal: null, tagValg: null }).model;
  if (!tmp?.site?.frame) return null;
  const r = await measureAerial(d, tmp);
  if (r) d.tagMaal = { ...r, maalt: new Date().toISOString() };
  return d.tagMaal;
}

/**
 * Kortets omrids af "huset" kan have skure og garager med, når de er bygget sammen med det. Kender vi husets eget areal
 * (BBR eller boligareal), skilles de fløje fra, som gør omridset for stort. UTM (m).
 * Returnerer { ring, skure: [{ ring, areal }] } – uændret ring og ingen skure, når arealet passer eller ikke kendes.
 */
export function splitWings(ring, need, valg = {}) {
  const same = { ring, skure: [], floeje: [] }; if (!ring || ring.length < 4) return same;
  const f = frameOf(ring); let outer; try { outer = orthogonalize(ring.map(f.fwd)); } catch { return same; }
  const rects = rectangles(outer), A = (r) => ((r.x1 - r.x0) * (r.y1 - r.y0)) / 1e6, total = rects.reduce((s, r) => s + A(r), 0);
  if (rects.length < 2 || rects.length > 9) return same;
  const toRing = (r) => [[r.x0, r.y0], [r.x1, r.y0], [r.x1, r.y1], [r.x0, r.y1]].map(f.back), mid = (r) => f.back([(r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2]), c0 = mid(rects[0]);
  // fløjene (alt andet end hovedblokken) med mål og retning – så brugeren selv kan sige, hvad der er skur
  const floeje = rects.slice(1).map((r, n) => { const c = mid(r), dx = c[0] - c0[0], dy = c[1] - c0[1], l = Math.max(r.x1 - r.x0, r.y1 - r.y0) / 1000, b = Math.min(r.x1 - r.x0, r.y1 - r.y0) / 1000;
    return { i: n + 1, areal: Math.round(A(r)), l: Math.round(l * 10) / 10, b: Math.round(b * 10) / 10, retning: Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "øst" : "vest") : dy > 0 ? "nord" : "syd", skur: false, valgt: valg[n + 1] === "skur" || valg[n + 1] === "hus" }; }).filter((w) => w.areal >= 4);
  const forced = Object.values(valg).some((v) => v === "skur");
  if (!forced && (!(need > 20) || total <= need * 1.2)) return { ...same, floeje };
  // prøv alle måder at tage fløje fra på (hovedblokken bliver altid): den, der rammer husets areal bedst, vinder. Brugerens valg ligger fast.
  const touch = (a, b) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) >= -50 && Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) >= -50 && (Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 300 || Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > 300);
  let best = null;
  for (let mask = 1; mask < 1 << (rects.length - 1); mask++) {
    const isOff = (i) => (mask >> (i - 1)) & 1;
    if (rects.some((_, i) => i > 0 && ((valg[i] === "skur" && !isOff(i)) || (valg[i] === "hus" && isOff(i)) || (!(need > 20) && !valg[i] && isOff(i))))) continue;
    const off = rects.filter((_, i) => i > 0 && isOff(i)), keep = rects.filter((r) => !off.includes(r));
    if (off.some((r) => A(r) < 4)) continue;
    const seen = new Set([keep[0]]); for (let grew = true; grew;) { grew = false; for (const r of keep) if (!seen.has(r) && [...seen].some((q) => touch(q, r))) { seen.add(r); grew = true; } }
    if (seen.size !== keep.length && !forced) continue;                   // huset må ikke falde i to stykker
    const err = need > 20 ? Math.abs(keep.reduce((s, r) => s + A(r), 0) - need) / need : 0;
    if (!best || err < best.err) best = { err, keep, off };
  }
  if (!best || (!forced && (best.err > 0.15 || best.err >= Math.abs(total - need) / need - 0.08))) return { ...same, floeje };
  let hus; try { hus = unionRings(best.keep.map(toRing)); } catch { return { ...same, floeje }; }
  for (const w of floeje) w.skur = best.off.includes(rects[w.i]);
  // fløje, der ligger op ad hinanden, er ét skur
  const groups = []; for (const r of best.off) { const g = groups.find((q) => q.some((o) => touch(o, r))); if (g) g.push(r); else groups.push([r]); }
  const skure = groups.map((g) => { let rg; try { rg = unionRings(g.map(toRing)); } catch { rg = toRing(g[0]); } return { ring: rg, areal: Math.round(g.reduce((s, r) => s + A(r), 0)), udskilt: true }; });
  return { ring: hus, skure, floeje };
}
