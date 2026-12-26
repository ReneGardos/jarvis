// Plantegning fra billede: AI'en peger på rummene (firkanter i billedet + de mål der står trykt),
// og resten regnes her – kanter rettes ind, målestokken findes ud fra de trykte mål, og vægge, døre
// og vinduer bygges ud fra rummenes naboskab. Rene funktioner (ingen DOM), så det kan testes.
//
// Hvorfor ikke lade AI'en skrive væggene direkte? En lille billedmodel kan godt se HVOR rummene er,
// men den kan ikke holde 40 vægge med millimetermål i hovedet – så bliver det et opdigtet hus.

export const TRACE_PROMPT = `Du aflæser plantegninger. Svar KUN med JSON – ingen forklaring:
{"rum":[{"navn":"Stue","x0":0,"y0":0,"x1":0,"y1":0,"maal":["4,00m"]}],"doere":[{"x":0,"y":0,"yder":false}],"vinduer":[{"x":0,"y":0,"b":0}],"inventar":[{"type":"badekar","x":0,"y":0,"lodret":true}],"ude":["Overdækket"]}
Regler:
- Koordinater er heltal 0-1000: x er promille af billedets BREDDE fra venstre, y er promille af billedets HØJDE fra toppen.
- Tag ALLE indendørs rum med – også gang, entré, wc, bryggers, udhus, depot. Tæl efter: hvert navn på tegningen skal med.
- Hvert rum er en firkant (x0,y0 = øverste venstre hjørne af gulvet, x1,y1 = nederste højre). Et L-formet rum deles i to firkanter med SAMME navn.
- Rum der ligger ved siden af hinanden skal dele kant (samme x eller y), så der ikke er huller imellem.
- "maal": de mål der står trykt inde i rummet, præcis som de står (fx "3,46m"). Tom liste hvis ingen.
- "doere": midten af hver dør. "yder": true for døre ud til det fri.
- "vinduer": midten af hvert vindue i ydervæggen, "b" = vinduets længde i promille.
- "inventar": det faste inventar der er TEGNET på planen, med midtpunkt. type er én af: badekar, bruser, toilet, haandvask, koekken (køkkenbord/skabsrække), koeleskab, komfur, vask (køkkenvask), vaskemaskine, garderobe (skab, ofte mærket "S"), seng, sofa, spisebord, pejs. "lodret": true hvis tingen er længst i billedets højde.
- "ude": navne på udendørs/overdækkede arealer (terrasse, carport, overdækket) – de skal IKKE med i "rum".`;

import { CATALOG, addItem, autoFurnish } from "./cad-items.js";
import { detectRooms } from "./cad-plan.js";
import { applyBuild, buildForTykkelse } from "./cad-build.js";

// Anden runde: AI'en får listen over de rum, der er fundet, og skal kun svare med dem, der mangler
export const MISSING_PROMPT = `Du kontrollerer en aflæsning af en plantegning. Du får listen over de rum, der ALLEREDE er fundet. Se på billedet og find de rumnavne, der står på tegningen, men IKKE er på listen (tæl også: står der "Værelse" tre gange, skal der være tre).
Svar KUN med JSON i samme format: {"rum":[{"navn":"Wc","x0":0,"y0":0,"x1":0,"y1":0,"maal":[]}]} – koordinater er heltal 0-1000 (x = promille af bredden fra venstre, y = promille af højden fra toppen). Mangler der ingen, så svar {"rum":[]}. Gentag ikke rum fra listen.`;

/** Læg rum fra anden runde oven i aflæsningen. Rum, der dækker et allerede fundet rum (samme sted), springes over. */
export function mergeTrace(trace, extra) {
  const t = parseTrace(trace), e = parseTrace(extra), added = [];
  const overlap = (a, b) => { const w = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), h = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0); return w > 0 && h > 0 ? (w * h) / Math.min((a.x1 - a.x0) * (a.y1 - a.y0), (b.x1 - b.x0) * (b.y1 - b.y0)) : 0; };
  for (const r of e.rum) { if ([...t.rum, ...added].some((o) => overlap(o, r) > 0.6)) continue; added.push(r); }
  return { ...t, rum: [...t.rum, ...added], tilfoejet: added.map((r) => r.navn) };
}
/** Navnene til anden runde: "Bad, Værelse ×3, Stue". */
export function foundList(trace) {
  const n = {}; for (const r of parseTrace(trace).rum) n[r.navn] = (n[r.navn] || 0) + 1;
  return Object.entries(n).map(([k, v]) => (v > 1 ? `${k} ×${v}` : k)).join(", ");
}

const num = (v) => (Number.isFinite(+v) ? +v : NaN);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const cap = (s) => { const t = String(s || "Rum").trim().toLowerCase(); return t.charAt(0).toUpperCase() + t.slice(1); };

/** Læs AI'ens svar (tåler kodeblokke og tekst omkring). Returnerer { rum, doere, vinduer, ude }. */
export function parseTrace(raw) {
  let j = raw; if (typeof raw === "string") { try { j = JSON.parse(raw.match(/\{[\s\S]*\}/)?.[0] || "{}"); } catch { j = {}; } }
  const rum = [];
  for (const r of j?.rum || j?.rooms || []) {
    let x0 = num(r.x0), y0 = num(r.y0), x1 = num(r.x1), y1 = num(r.y1);
    if (![x0, y0, x1, y1].every(Number.isFinite)) continue;
    if (x1 < x0) [x0, x1] = [x1, x0]; if (y1 < y0) [y0, y1] = [y1, y0];
    x0 = clamp(x0, 0, 1000); x1 = clamp(x1, 0, 1000); y0 = clamp(y0, 0, 1000); y1 = clamp(y1, 0, 1000);
    if (x1 - x0 < 8 || y1 - y0 < 8) continue;
    const maal = (Array.isArray(r.maal) ? r.maal : []).map(parseMeasure).filter((v) => v > 0.4 && v < 40);
    const pos = (v) => (Number.isFinite(+v) && +v > 0 ? +v : 0);
    rum.push({ navn: cap(r.navn || r.name), x0, y0, x1, y1, maal, ...(Array.isArray(r.tyk) && r.tyk.length === 4 ? { tyk: r.tyk.map((v) => pos(v)), iw: pos(r.iw), ih: pos(r.ih) } : {}), ...(pos(r.m2) && pos(r.ia) ? { m2: pos(r.m2), ia: pos(r.ia) } : {}), ...(Array.isArray(r.vaeg) ? { vaeg: r.vaeg.slice(0, 4).map(Boolean) } : {}), ...(r.let ? { let: true } : {}), ...(Number.isFinite(+r.gruppe) && r.gruppe !== null && r.gruppe !== "" ? { gruppe: +r.gruppe } : {}) });
  }
  const pts = (list) => (Array.isArray(list) ? list : []).map((p) => ({ x: num(p.x), y: num(p.y), b: num(p.b) || 0, yder: !!p.yder, ...(p.blad === false ? { blad: false } : {}), ...(typeof p.lodret === "boolean" ? { lodret: p.lodret } : {}), ...(p.s === 1 || p.s === -1 ? { s: p.s, h: p.h === 1 || p.h === -1 ? p.h : 0 } : {}), ...(p.dobbelt ? { dobbelt: true } : {}) })).filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
  const inventar = (Array.isArray(j?.inventar) ? j.inventar : []).map((p) => ({ type: String(p.type || "").toLowerCase().trim(), x: num(p.x), y: num(p.y), lodret: !!p.lodret })).filter((p) => p.type && Number.isFinite(p.x) && Number.isFinite(p.y)).slice(0, 60);
  return { rum, doere: pts(j?.doere || j?.doors), vinduer: pts(j?.vinduer || j?.windows), inventar, ude: (j?.ude || []).map(String), ...(num(j?.snap) > 0 ? { snap: num(j.snap) } : {}), ...(num(j?.px1) > 0 ? { px1: num(j.px1) } : {}), ...(num(j?.doerB) > 0 ? { doerB: num(j.doerB) } : {}) };
}

/** "3,46m" / "3.46 m" / "346 cm" / "3460" → meter. */
export function parseMeasure(s) {
  const t = String(s ?? "").toLowerCase().replace(/\s/g, ""), v = parseFloat(t.replace(",", "."));
  if (!Number.isFinite(v)) return 0;
  if (/mm$/.test(t) || v >= 400) return v / 1000;
  if (/cm$/.test(t) || (v >= 40 && !/m$/.test(t))) return v / 100;
  return v;
}

/**
 * Ret rummenes kanter ind efter de vægge, der faktisk er tegnet på billedet.
 * AI'en peger kun cirka (ofte 1-3 % ved siden af); her findes den mørke vægstreg nærmest hver kant, og kanten lægges midt i væggen.
 * gray = lysstyrke 0-255 pr. pixel (række for række), W × H pixels. Returnerer en ny aflæsning + hvor mange kanter der blev rettet.
 */
export function refineTrace(trace, gray, W, H, { dark = 110, win = 0.035 } = {}) {
  const t = parseTrace(trace); if (!gray || !W || !H || gray.length < W * H) return { ...t, rettet: 0 };
  const isDark = (x, y) => gray[y * W + x] < dark; let rettet = 0;
  // Find vægstregen nærmest "pos" (i pixels) på tværs af retningen, målt langs [a,b]
  const snap = (vertical, pos, a, b) => {
    const size = vertical ? W : H, span = Math.max(4, Math.round((vertical ? W : H) * win)), more = Math.ceil(span * 0.7), lo = Math.max(0, Math.round(pos - span) - more), hi = Math.min(size - 1, Math.round(pos + span) + more);   // lidt ekstra til hver side, så en væg i kanten af søgefeltet måles i fuld tykkelse
    const a0 = Math.max(0, Math.round(a)), b0 = Math.min((vertical ? H : W) - 1, Math.round(b)), n = b0 - a0 + 1; if (n < 6) return pos;
    const frac = [];
    for (let k = lo; k <= hi; k++) { let c = 0; for (let j = a0; j <= b0; j++) if (vertical ? isDark(k, j) : isDark(j, k)) c++; frac.push(c / n); }
    // sammenhængende bånd af mørke linjer = en væg; en dør- eller vinduesåbning må gerne bryde den (derfor 35 %)
    const bands = []; let start = -1;
    for (let i = 0; i <= frac.length; i++) { const on = i < frac.length && frac[i] >= 0.35; if (on && start < 0) start = i; if (!on && start >= 0) { bands.push([start, i - 1]); start = -1; } }
    if (!bands.length) return pos;
    const best = bands.map(([s, e]) => ({ c: lo + (s + e) / 2, w: e - s + 1 })).filter((b2) => b2.w >= 3 && Math.abs(b2.c - pos) <= span + b2.w / 2).sort((p, q) => Math.abs(p.c - pos) - Math.abs(q.c - pos))[0];
    if (!best) return pos; rettet++; hit = true; return best.c;
  };
  let hit = false; const edge = (...a) => { hit = false; const v = snap(...a); return [v, hit]; };
  const rum = t.rum.map((r) => {
    const x0 = (r.x0 / 1000) * W, x1 = (r.x1 / 1000) * W, y0 = (r.y0 / 1000) * H, y1 = (r.y1 / 1000) * H, mx = (x1 - x0) * 0.12, my = (y1 - y0) * 0.12;
    const [nx0, a0] = edge(true, x0, y0 + my, y1 - my), [nx1, a2] = edge(true, x1, y0 + my, y1 - my), [ny0, a1] = edge(false, y0, x0 + mx, x1 - mx), [ny1, a3] = edge(false, y1, x0 + mx, x1 - mx);
    // "vaeg" husker, hvilke kanter (x0, y0, x1, y1) der står på en tegnet væg – så to rum med samme navn ikke smelter sammen, når der er en væg imellem
    return { ...r, x0: (nx0 / W) * 1000, x1: (nx1 / W) * 1000, y0: (ny0 / H) * 1000, y1: (ny1 / H) * 1000, vaeg: [a0, a1, a2, a3] };
  });
  return { ...t, rum, rettet };
}

// Saml næsten ens koordinater til én fælles linje (væggene i billedet har tykkelse, så naborum rører ikke helt hinanden)
function snapAxis(vals, tol) {
  const s = [...vals].sort((a, b) => a - b), groups = [];
  for (const v of s) { const g = groups[groups.length - 1]; if (g && v - g[g.length - 1] <= tol) g.push(v); else groups.push([v]); }
  const centers = groups.map((g) => g.reduce((a, b) => a + b, 0) / g.length);
  return (v) => centers.reduce((best, c) => (Math.abs(c - v) < Math.abs(best - v) ? c : best), centers[0]);
}

/** Målestok (mm pr. enhed) ud fra de trykte mål: det bud flest mål er enige om. null hvis ingen mål. */
export function scaleFromMeasures(rects) {
  const cand = [], vgt = [], add = (c, w) => { if (Number.isFinite(c) && c > 0) { cand.push(c); vgt.push(w); } };
  // Trykte mål er indvendige (væg til væg): er rummets indvendige mål kendt (iw × ih fra billedets vægge), måles der mod dem.
  // Vægt = hvor langt målet rækker: et stort rum bestemmer målestokken bedre end et lille (afrunding og en pixel i vægkanten fylder mindre).
  for (const r of rects) { for (const v of r.maal || []) { add((v * 1000) / (r.iw || r.x1 - r.x0), v); add((v * 1000) / (r.ih || r.y1 - r.y0), v); }
    if (r.m2 && r.ia) add(Math.sqrt((r.m2 * 1e6) / r.ia), Math.sqrt(r.m2) * 2); }   // trykt areal ("27,8 m²") mod gulvets flade på billedet
  if (!cand.length) return null;
  let best = null;
  for (const c of cand) { const inl = cand.map((d, i) => i).filter((i) => Math.abs(cand[i] - c) / c < 0.07); if (!best || inl.length > best.length) best = inl; }
  if (best.length < 2 && cand.length > 2) return null;
  if (!rects.some((r) => r.iw || r.ia)) return best.reduce((a, i) => a + cand[i], 0) / best.length;   // AI-skitse uden målte vægge: som hidtil, snittet af dem, der er enige
  // Finpudsning (målte vægge): de, der er enige inden for 2,5 % af midten, vejet efter størrelse
  const s = best.map((i) => cand[i]).sort((a, b) => a - b), md = s[s.length >> 1], taet = best.filter((i) => Math.abs(cand[i] - md) / md < 0.025), brug = taet.length >= 2 ? taet : best;
  const W = brug.reduce((a, i) => a + vgt[i] ** 2, 0); return brug.reduce((a, i) => a + cand[i] * vgt[i] ** 2, 0) / W;
}

/**
 * Byg en CAD-model ud fra de aflæste rum.
 * aspect = billedets bredde / højde (koordinaterne er promille af hver sin led). area = kendt boligareal i m² (bruges kun, hvis der ingen mål står på tegningen).
 */
// Aflæst inventar → katalogets typer
const ITEM_OF = { badekar: "badekar", bruser: "bruser", brus: "bruser", toilet: "toilet", wc: "toilet", haandvask: "haandvask", håndvask: "haandvask", koekken: "koekken", køkken: "koekken", koekkenbord: "koekken", koeleskab: "koeleskab", køleskab: "koeleskab", komfur: "komfur", kogeplade: "komfur", vask: "haandvask", koekkenvask: "haandvask", vaskemaskine: "vask", toerretumbler: "tumbler", tørretumbler: "tumbler", garderobe: "garderobe", skab: "garderobe", seng: "seng2", dobbeltseng: "seng2", enkeltseng: "seng1", sofa: "sofa", spisebord: "spisebord", skrivebord: "skrivebord" };

export function traceToModel(trace, { aspect = 1, area = 0, wallHeight = 2500, furnish = true } = {}) {
  const t = parseTrace(trace);
  if (t.rum.length < 2) return null;
  // 1) Ens enheder i begge led (promille af højden)
  let R = t.rum.map((r) => ({ ...r, x0: r.x0 * aspect, x1: r.x1 * aspect }));
  const maalt = R.some((r) => r.tyk);   // kanterne er målt på billedets vægge og ligger allerede midt i dem
  const ext = Math.max(Math.max(...R.map((r) => r.x1)) - Math.min(...R.map((r) => r.x0)), Math.max(...R.map((r) => r.y1)) - Math.min(...R.map((r) => r.y0)));
  const tol = maalt && t.snap ? Math.max(t.snap, ext * 0.0025) : ext * 0.022, sx = snapAxis(R.flatMap((r) => [r.x0, r.x1]), tol), sy = snapAxis(R.flatMap((r) => [r.y0, r.y1]), tol);
  // 2) Målestok ud fra de trykte mål (før kanterne flyttes, så de passer til det AI'en så)
  // De trykte mål er indvendige (gulv til gulv), mens væggene her tegnes på midterlinjen og æder lidt af hvert rum – derfor 4,5 % oveni.
  let mmPer = scaleFromMeasures(R), maalFra = mmPer ? "trykte mål" : ""; if (mmPer && !maalt) mmPer *= 1.045;
  R = R.map((r) => ({ ...r, raw: [r.x0, r.y0, r.x1, r.y1], x0: sx(r.x0), x1: sx(r.x1), y0: sy(r.y0), y1: sy(r.y1) })).filter((r) => r.x1 - r.x0 > tol && r.y1 - r.y0 > tol);
  if (R.length < 2) return null;
  const unitArea = () => { let a = 0; forCells((i, j, k, xs, ys) => { if (k >= 0) a += (xs[i + 1] - xs[i]) * (ys[j + 1] - ys[j]); }); return a; };
  // 3) Gitter af alle kanter; hver celle hører til ét rum (det mindste, hvis to firkanter overlapper)
  const xs = [...new Set(R.flatMap((r) => [r.x0, r.x1]))].sort((a, b) => a - b), ys = [...new Set(R.flatMap((r) => [r.y0, r.y1]))].sort((a, b) => a - b);
  const sizeOf = (r) => (r.x1 - r.x0) * (r.y1 - r.y0);
  const cell = (i, j) => { const cx = (xs[i] + xs[i + 1]) / 2, cy = (ys[j] + ys[j + 1]) / 2; let k = -1; R.forEach((r, n) => { if (cx > r.x0 && cx < r.x1 && cy > r.y0 && cy < r.y1 && (k < 0 || sizeOf(r) < sizeOf(R[k]))) k = n; }); return k; };
  const grid = xs.slice(0, -1).map((_, i) => ys.slice(0, -1).map((__, j) => cell(i, j)));
  function forCells(fn) { for (let i = 0; i < xs.length - 1; i++) for (let j = 0; j < ys.length - 1; j++) fn(i, j, grid[i][j], xs, ys); }
  // Små huller helt omgivet af rum (en skorsten, et skab AI'en sprang over) lægges til nabo-rummet, så huset ikke får gårdhaver
  for (let pass = 0; pass < 2; pass++) forCells((i, j, k) => {
    if (k >= 0) return; const nb = [grid[i - 1]?.[j], grid[i + 1]?.[j], grid[i][j - 1], grid[i][j + 1]];
    if (nb.every((v) => v !== undefined && v >= 0) && (xs[i + 1] - xs[i]) * (ys[j + 1] - ys[j]) < ext * ext * 0.02) grid[i][j] = nb[0];
  });
  // Ingen mål på tegningen: kendt boligareal (BBR), ellers dørenes bredde (en almindelig dør sidder i et hul på 0,90 m), ellers et skøn på 140 m²
  if (!mmPer && area > 20) { mmPer = Math.sqrt((area * 1e6) / unitArea()); maalFra = "boligareal"; }
  if (!mmPer && t.doerB) { mmPer = 900 / t.doerB; maalFra = "dørenes bredde"; }
  if (!mmPer) { mmPer = Math.sqrt((140 * 1e6) / unitArea()); maalFra = "skøn"; }
  const X = (v) => Math.round(((v - xs[0]) * mmPer) / 10) * 10, Y = (v) => Math.round(((ys[ys.length - 1] - v) * mmPer) / 10) * 10;   // y vendes: nord (toppen af billedet) er størst y
  // Samme navn + naboer = samme rum (L-formede rum), så der ikke kommer væg midt i stuen
  const group = R.map((_, n) => n), find = (n) => (group[n] === n ? n : (group[n] = find(group[n])));
  const touch = (a, b) => (Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > tol && (a.y1 === b.y0 || b.y1 === a.y0)) || (Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > tol && (a.x1 === b.x0 || b.x1 === a.x0));
  // …men kun når AI'en tegnede dem helt sammen. Er der et mellemrum (en væg) mellem to rum med samme navn, er det to rum – fx tre værelser på række.
  const rawGap = (a, b) => Math.max(Math.max(a.raw[0], b.raw[0]) - Math.min(a.raw[2], b.raw[2]), Math.max(a.raw[1], b.raw[1]) - Math.min(a.raw[3], b.raw[3]));
  const wallBetween = (a, b) => { if (!a.vaeg && !b.vaeg) return false; const A = a.vaeg || [], B = b.vaeg || [];
    return a.x1 === b.x0 ? A[2] || B[0] : b.x1 === a.x0 ? A[0] || B[2] : a.y1 === b.y0 ? A[3] || B[1] : b.y1 === a.y0 ? A[1] || B[3] : false; };
  // Kommer rummene fra billedets vægge (plan-pixels), ved vi præcis, hvilke firkanter der er samme rum: dem med samme "gruppe" – uanset navn (køkken + spisestue uden væg imellem)
  R.forEach((a, i) => R.forEach((b, j) => { if (i >= j) return;
    if (a.gruppe != null && b.gruppe != null) { if (a.gruppe === b.gruppe) group[find(j)] = find(i); return; }
    if (a.navn === b.navn && touch(a, b) && !wallBetween(a, b) && (a.vaeg || b.vaeg || rawGap(a, b) < ext * 0.004)) group[find(j)] = find(i); }));
  const gid = (k) => (k < 0 ? -1 : find(k)), at = (i, j) => (i < 0 || j < 0 || i >= xs.length - 1 || j >= ys.length - 1 ? -1 : gid(grid[i][j]));
  // 4) Kanter: mellem rum og ude = ydervæg, mellem to forskellige rum = indervæg
  const segs = [];   // { v: lodret?, k: fast koordinat, a, b, type, rooms:[g1,g2] }
  for (let i = 0; i <= xs.length - 1; i++) for (let j = 0; j < ys.length - 1; j++) { const l = at(i - 1, j), r = at(i, j); if (l !== r) segs.push({ v: true, k: xs[i], a: ys[j], b: ys[j + 1], type: l < 0 || r < 0 ? "ext" : "int", rooms: [l, r] }); }
  for (let j = 0; j <= ys.length - 1; j++) for (let i = 0; i < xs.length - 1; i++) { const u = at(i, j - 1), d = at(i, j); if (u !== d) segs.push({ v: false, k: ys[j], a: xs[i], b: xs[i + 1], type: u < 0 || d < 0 ? "ext" : "int", rooms: [u, d] }); }
  segs.sort((p, q) => p.v - q.v || p.k - q.k || p.a - q.a);
  // Indervægge samles på tværs af rum; ydervægge kun i lige forlængelse (hjørner bryder dem)
  const merged = [];
  for (const s of segs) {
    const last = merged[merged.length - 1];
    if (last && last.v === s.v && last.k === s.k && last.type === s.type && Math.abs(last.b - s.a) < 1e-6 && (s.type === "int" || (last.rooms[0] < 0) === (s.rooms[0] < 0))) { last.b = s.b; last.parts.push(s); }
    else merged.push({ ...s, parts: [s] });
  }
  // Vægge af samme slags tegnes lige tykke: afviger en væg højst halvanden pixel fra det mest almindelige for ydervægge/indervægge, får den den tykkelse.
  const tykAf = (s) => { const v = []; for (const r of R) { if (!r.tyk) continue; const a0 = s.v ? r.y0 : r.x0, a1 = s.v ? r.y1 : r.x1; if (Math.min(a1, s.b) - Math.max(a0, s.a) <= tol) continue;
      if ((s.v ? r.x0 : r.y0) === s.k && r.tyk[s.v ? 0 : 1]) v.push(r.tyk[s.v ? 0 : 1]); if ((s.v ? r.x1 : r.y1) === s.k && r.tyk[s.v ? 2 : 3]) v.push(r.tyk[s.v ? 2 : 3]); }
    v.sort((p, q) => p - q); return v.length ? v[v.length >> 1] : 0; };
  const typisk = {}; if (maalt) for (const ty of ["ext", "int"]) { const v = []; for (const s of merged) if (s.type === ty) { const k = tykAf(s); if (k) for (let n = Math.max(1, Math.round((s.b - s.a) / tol)); n > 0; n--) v.push(k); } v.sort((p, q) => p - q); typisk[ty] = v.length ? v[v.length >> 1] : 0; }
  const walls = merged.map((s) => {
    const w = s.v ? { x1: X(s.k), y1: Y(s.a), x2: X(s.k), y2: Y(s.b) } : { x1: X(s.a), y1: Y(s.k), x2: X(s.b), y2: Y(s.k) };
    // Vægtykkelsen, som den er tegnet: målt uden for de firkanter, der har kant på denne væg
    let thickness = s.type === "ext" ? 350 : 108;
    if (maalt) { let k = tykAf(s); const ty = typisk[s.type]; if (ty && (!k || Math.abs(k - ty) <= 1.6 * (t.px1 || 0))) k = ty;
      const mm = Math.round((k * mmPer) / 10) * 10; if (mm >= 50 && mm <= 700) thickness = mm; }
    return { ...w, thickness, type: s.type, openings: [], _s: s };
  }).filter((w) => Math.hypot(w.x2 - w.x1, w.y2 - w.y1) > 200);
  // 5) Døre og vinduer
  const len = (w) => Math.hypot(w.x2 - w.x1, w.y2 - w.y1);
  const project = (w, px, py) => { const L = len(w), ux = (w.x2 - w.x1) / L, uy = (w.y2 - w.y1) / L, d = (px - w.x1) * ux + (py - w.y1) * uy; return { pos: clamp(d, 0, L), dist: Math.hypot(px - (w.x1 + ux * clamp(d, 0, L)), py - (w.y1 + uy * clamp(d, 0, L))) }; };
  const free = (w, pos, width) => pos - width / 2 > 120 && pos + width / 2 < len(w) - 120 && !w.openings.some((o) => Math.abs(o.pos - pos) < (o.width + width) / 2 + 150);
  const place = (w, pos, o) => { const L = len(w); let width = Math.min(o.width, L - 300); if (width < (o.type === "window" && maalt ? 300 : 600)) return false; pos = clamp(pos, width / 2 + 130, L - width / 2 - 130); if (!free(w, pos, width)) return false; w.openings.push({ ...o, width, pos: Math.round(pos) }); return true; };
  // Er åbningen målt på billedet, ved vi, hvilken led den ligger på, og at den sidder I væggen: så skal den ligge inden for væggens tykkelse og på en væg i samme retning.
  // (ellers kunne en streg inde i et rum blive til et vindue i den nærmeste ydervæg)
  const nearest = (p, type) => { const px = X(p.x * aspect), py = Y(p.y), kendt = maalt && typeof p.lodret === "boolean"; let best = null;
    for (const w of walls) { if (type && w.type !== type) continue; if (kendt && w._s.v !== p.lodret) continue; const q = project(w, px, py); if (!best || q.dist < best.dist) best = { w, ...q }; }
    return best && best.dist < (kendt ? best.w.thickness / 2 + 200 : Math.max(700, ext * mmPer * 0.05)) ? best : null; };
  // Dørens bredde og slag, som de er tegnet (kun når de er målt på billedet): hængselside og hvilket rum den slår ind i.
  const slagAf = (d, w) => { if (!d.s) return {}; const L = len(w), ux = (w.x2 - w.x1) / L, uy = (w.y2 - w.y1) / L, lod = Math.abs(uy) > Math.abs(ux);
    const vend = lod ? d.s * uy < 0 : d.s * ux < 0, hs = d.h ? (lod ? -d.h * uy > 0 : d.h * ux > 0) : false; return { ...(vend ? { vend: true } : {}), ...(hs ? { hs: true } : {}), ...(d.dobbelt ? { slag: "dobbelt" } : {}) }; };
  const doerMaalt = (d, w, ext) => { const b = maalt && d.b ? Math.round((d.b * mmPer * (w._s.v ? 1 : aspect)) / 10) * 10 : 0; return { type: "door", width: b >= 600 && b <= (d.dobbelt ? 2400 : 1300) ? b : ext ? 1000 : 900, height: 2100, sill: 0, ...slagAf(d, w) }; };
  const door = (ext) => ({ type: "door", width: ext ? 1000 : 900, height: 2100, sill: 0 }), win = (width) => ({ type: "window", width, height: 1200, sill: 900 });
  // Et dørhul UDEN dørblad (kun fra pixel-aflæsning): i en ydervæg er det et vindue, hvor stregerne ikke kunne ses; i en indervæg en åben passage uden dør
  const bredde = (d, w) => Math.round((d.b * mmPer * (w._s.v ? 1 : aspect)) / 50) * 50;
  for (const d of t.doere) { const hit = nearest(d, d.yder ? "ext" : null); if (!hit) continue; const ext_ = hit.w.type === "ext";
    if (d.blad === false && ext_) place(hit.w, hit.pos, win(clamp(bredde(d, hit.w) || 1200, 600, 3000)));
    else if (d.blad === false) place(hit.w, hit.pos, { ...door(false), width: clamp(bredde(d, hit.w) || 900, 800, 2400), open: true });
    else place(hit.w, hit.pos, doerMaalt(d, hit.w, ext_)); }
  for (const v of t.vinduer) { const hit = nearest(v, "ext"); if (hit) { const trin = maalt ? 10 : 100; place(hit.w, hit.pos, win(clamp(Math.round((v.b * mmPer * (hit.w._s.v ? 1 : aspect)) / trin) * trin || 1200, maalt ? 300 : 600, maalt ? 6000 : 3000))); } }
  // Mangler der døre/vinduer (AI'en så dem ikke), sættes fornuftige: en dør ind til hvert rum, et vindue i hvert opholdsrum med ydervæg
  const groups = [...new Set(R.map((_, n) => find(n)))], nameOf = (g) => R[g].navn, isHall = (g) => /gang|entr|forstue|fordeling|hall/i.test(nameOf(g));
  const hasDoor = (g) => walls.some((w) => w.openings.some((o) => o.type === "door" && w._s.parts.some((p) => p.rooms.includes(g) && Math.abs(mid(w, p) - o.pos) <= partLen(p) / 2 + 1)));
  function partLen(p) { return (p.b - p.a) * mmPer; }
  function mid(w, p) { const m = (p.a + p.b) / 2; return w._s.v ? Math.abs(Y(m) - w.y1) : Math.abs(X(m) - w.x1); }
  // Er dørene aflæst direkte på billedets vægge (plan-pixels), tegnes KUN dem, der står på tegningen – ingen gættede døre.
  // Ellers (AI-skitse uden døre) får hvert rum én dør, og den mærkes "gaet", så den kan kendes og fjernes igen.
  const tegnede = walls.reduce((n, w) => n + w.openings.filter((o) => o.type === "door" && !o.open).length, 0), gaetDoere = !(trace?.pixel && tegnede > 0);
  let gaet = 0;
  for (const g of groups) {
    if (!gaetDoere || hasDoor(g)) continue;
    const opts = []; for (const w of walls) for (const p of w._s.parts) if (p.rooms.includes(g)) { const other = p.rooms[0] === g ? p.rooms[1] : p.rooms[0]; opts.push({ w, p, other, score: (other >= 0 && isHall(other) ? 3 : other >= 0 ? 2 : isHall(g) ? 1 : 0) * 1e6 + partLen(p) }); }
    for (const o of opts.sort((a, b) => b.score - a.score)) { if (o.score < 1e6) break; if (place(o.w, mid(o.w, o.p), { ...door(o.w.type === "ext"), gaet: true })) { gaet++; break; } }
  }
  // Lette rum (udestue, udhus med glas): ydervæggene er glas fra gulv til tag mellem stolperne
  const letG = new Set(R.map((r, n) => (r.let ? find(n) : -1)).filter((g) => g >= 0));
  for (const w of walls) if (w.type === "ext") for (const p of w._s.parts) { const g = p.rooms.find((x) => x >= 0); if (!letG.has(g)) continue; const L = partLen(p); if (L < 900) continue;
    const n = Math.max(1, Math.round(L / 1500)), bw = Math.floor((L - 300 - (n - 1) * 120) / n / 10) * 10, start = mid(w, p) - L / 2 + 150;
    for (let k = 0; k < n; k++) place(w, start + bw / 2 + k * (bw + 120), { type: "window", width: bw, height: 1900, sill: 200, glasvaeg: true }); w.thickness = 150; }
  const wet = /bad|wc|toilet|bryggers|depot|udhus|gang|entr|skab|teknik|garderobe/i;
  // Er vinduerne aflæst på billedets vægge, tegnes kun dem, der står på tegningen (som med dørene) – et rum uden vindue har ikke noget.
  const vinduerTegnet = walls.reduce((n, w) => n + w.openings.filter((o) => o.type === "window" && !o.glasvaeg).length, 0), gaetVinduer = !(trace?.pixel && maalt && vinduerTegnet >= 2);
  for (const g of groups) {
    if (!gaetVinduer) break;
    const mine = []; for (const w of walls) if (w.type === "ext") for (const p of w._s.parts) if (p.rooms.includes(g)) mine.push({ w, p });
    if (!mine.length || mine.some(({ w, p }) => w.openings.some((o) => o.type !== "door" && Math.abs(mid(w, p) - o.pos) <= partLen(p) / 2))) continue;
    const best = mine.sort((a, b) => partLen(b.p) - partLen(a.p))[0], small = wet.test(nameOf(g));
    place(best.w, mid(best.w, best.p), small ? { ...win(600), height: 600, sill: 1500 } : win(clamp(Math.round((partLen(best.p) * 0.45) / 100) * 100, 900, 2400)));
  }
  // Hoveddøren: en entré har en dør til det fri. Er den ikke fundet, er "vinduet" i entréens ydervæg døren
  // (en yderdør tegnes ofte med tærskel-streger og sideparti og ligner et vindue på billedet). Ellers sættes en dør i entréens ydervæg. Mærket "gaet".
  for (const eg of groups.filter((g) => /entr|forstue|vindfang/i.test(nameOf(g)))) {
    { const c = []; for (const w of walls) if (w.type === "ext") for (const p of w._s.parts) if (p.rooms.includes(eg)) c.push({ w, p });
      let ok = false;
      if (!c.length || c.some(({ w, p }) => w.openings.some((o) => o.type === "door" && Math.abs(mid(w, p) - o.pos) <= partLen(p) / 2))) continue;   // entréen har allerede sin yderdør
      for (const { w, p } of c) { const k = w.openings.findIndex((o) => o.type !== "door" && !o.glasvaeg && Math.abs(mid(w, p) - o.pos) <= partLen(p) / 2); if (k < 0) continue; const o = w.openings[k]; w.openings[k] = { ...door(true), width: clamp(o.width, 800, 1000), pos: o.pos, gaet: true, hoved: true }; ok = true; break; }
      if (!ok) for (const { w, p } of c.sort((x, y) => partLen(y.p) - partLen(x.p))) if (place(w, mid(w, p), { ...door(true), gaet: true, hoved: true })) { ok = true; break; }
      if (ok) gaet++; } }
  for (const w of walls) { w.openings.sort((a, b) => a.pos - b.pos); delete w._s; }
  // 6) Rumnavne midt i (den største firkant af) hvert rum
  const labels = groups.flatMap((g) => { const mine = R.filter((_, n) => find(n) === g); return [...new Set(mine.map((r) => r.navn))].map((navn) => { const r = mine.filter((q) => q.navn === navn).sort((a, b) => sizeOf(b) - sizeOf(a))[0]; return { x: X((r.x0 + r.x1) / 2), y: Y((r.y0 + r.y1) / 2), text: navn }; }); });
  const m2 = Math.round((unitArea() * mmPer * mmPer) / 1e5) / 10;
  // 7) Inventar: det der er tegnet på planen sættes samme sted (holdt inde i sit rum); rum uden inventar møbleres efter rumtype
  let model = { walls, labels, items: [], wallHeight, slab: true };
  let sat = 0;
  if (furnish) {
    const boxes = R.map((r) => ({ x0: X(r.x0), x1: X(r.x1), y0: Y(r.y1), y1: Y(r.y0) }));
    for (const it of t.inventar || []) {
      const type = ITEM_OF[it.type.replace(/[^a-zæøå]/g, "")], c = CATALOG[type]; if (!c) continue;
      let px = X(it.x * aspect), py = Y(it.y); const b = boxes.find((q) => px > q.x0 && px < q.x1 && py > q.y0 && py < q.y1); if (!b) continue;
      const long = Math.max(c.w, c.d), short = Math.min(c.w, c.d), rot = (c.w >= c.d) === !!it.lodret ? 90 : 0, hw = (it.lodret ? short : long) / 2, hd = (it.lodret ? long : short) / 2, pad = 90;
      if (b.x1 - b.x0 < hw * 2 + pad * 2 || b.y1 - b.y0 < hd * 2 + pad * 2) continue;   // tingen kan ikke være i rummet – så er aflæsningen forkert
      px = clamp(px, b.x0 + hw + pad, b.x1 - hw - pad); py = clamp(py, b.y0 + hd + pad, b.y1 - hd - pad);
      model = addItem(model, type, [Math.round(px), Math.round(py)], { rot }); sat++;
    }
    try { model = autoFurnish(model, detectRooms(model)); } catch { /* møblering er en ekstra – tegningen er vigtigst */ }
  }
  // Tilbygningens rum får eget fladt tag (roof3d.js)
  const tilbygRects = R.filter((r) => r.let).map((r) => ({ x0: X(r.x0), x1: X(r.x1), y0: Y(r.y1), y1: Y(r.y0), type: "flat", tilbyg: true }));
  if (tilbygRects.length) model = { ...model, roofParts: tilbygRects };
  // Målte vægge: vælg en opbygning, hvis tykkelse passer med tegningen, så Tegning ikke lægger sin standardvæg (398 mm) ind i stedet og gør rummene mindre.
  // En væg, der er tegnet tydeligt tykkere eller tyndere end de andre, beholder sin egen tykkelse.
  let byg = null;
  if (maalt) { const mm = (ty) => (typisk[ty] ? Math.round((typisk[ty] * mmPer) / 10) * 10 : 0), bf = buildForTykkelse(mm("ext"), mm("int"));
    if (bf) { const foer = model.walls.map((w) => w.thickness), sat = applyBuild(model, bf); byg = sat.build;
      model = { ...sat, walls: sat.walls.map((w, n) => (Math.abs(foer[n] - w.thickness) > 30 || (w.type === "ext" ? !bf.ext : !bf.int) ? { ...w, thickness: foer[n] } : w)) }; } }
  return { ...model, items: model.items || [], slab: true, roof: { type: "gable", pitch: 25, overhang: 500 }, meta: { kilde: "Plantegning fra billede", doereTegnet: tegnede, doereGaet: gaet, tilbygning: [...new Set(R.filter((r) => r.let).map((r) => r.navn))], rum: labels.length, areal: m2, maalestok: Math.round(mmPer * 100) / 100, inventarAflaest: sat, maalFundet: !!scaleFromMeasures(t.rum.map((r) => ({ ...r, x0: r.x0 * aspect, x1: r.x1 * aspect }))), maalFra, ...(maalt ? { maaltPaaBilledet: true } : {}), ...(byg ? { opbygningEfterTegning: true } : {}) } };
}

/** Kort tjek af resultatet til brugeren: hvad blev fundet, og hvad bør ses efter. */
export function traceSummary(m, trace) {
  if (!m) return "";
  const d = m.walls.reduce((n, w) => n + w.openings.filter((o) => o.type === "door").length, 0), v = m.walls.reduce((n, w) => n + w.openings.filter((o) => o.type !== "door").length, 0);
  const inv = (m.items || []).length;
  return `${m.meta.rum} rum · ca. ${String(m.meta.areal).replace(".", ",")} m² · ${d} døre${m.meta.doereGaet ? ` (heraf ${m.meta.doereGaet} sat af Jarvis – se Projekt → Rum)` : ""} · ${v} vinduer` + (inv ? ` · ${inv} stk. inventar${m.meta.inventarAflaest ? ` (${m.meta.inventarAflaest} aflæst fra tegningen)` : ""}` : "") + (trace?.pixel ? " · rummene er målt direkte på billedets vægge" + (m.meta.maaltPaaBilledet ? " – også vægtykkelser, dørenes bredde og slag og vinduernes bredde" : "") : "") + (m.meta.tilbygning?.length ? ` · let konstruktion (glas/stolper – tilbygning): ${m.meta.tilbygning.join(", ")}` : "") + (trace?.tabt?.length ? ` · ikke lukkede rum (ikke tegnet): ${trace.tabt.join(", ")}` : "") + (trace?.rettet ? ` · ${trace.rettet} vægkanter målt på billedet` : "") + (trace?.tilfoejet?.length ? ` · fundet i anden gennemgang: ${trace.tilfoejet.join(", ")}` : "") + (m.meta.maalFundet ? " · målestok fra de trykte mål" : m.meta.maalFra === "dørenes bredde" ? " · ingen mål fundet på tegningen, så størrelsen er anslået ud fra dørenes bredde (0,90 m)" : " · ingen mål fundet på tegningen, så størrelsen er anslået") + (trace?.ude?.length ? ` · udeladt: ${trace.ude.join(", ")}` : "");
}
