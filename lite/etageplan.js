// Huse i to etager: hver etage får sin egen plan, og trappen passer sammen.
// Stueplan: entré med trappe, toilet, bryggers, køkken og stue. 1. sal: værelser, bad og gang. Rene funktioner (mm).
import { stairSteps } from "./levels.js";
import { normalizeProgram, vendNS } from "./plan.js";

const T = 108, GANG = 1200, ENT = 2100, SKAKT = 1050, DA = 4700, LOEB = 3500, H = 2600;
// Mindste bredde af rummene. Små rum har fast bredde, så de ikke vokser med huset
const MIN = { bad: 2000, depot: 1500, kontor: 2200, vaerelse: 2300, sovevaerelse: 2700, koekken: 2300, alrum: 2900, spisestue: 2600, stue: 3300, udestue: 2600 }, FAST = { toilet: 1400, bryggers: 2000, bad: 2200, depot: 1600 };
const OPHOLD = ["koekken", "alrum", "spisestue", "stue", "udestue"], LILLE = ["bad", "toilet", "bryggers", "depot"], sum = (a, f) => a.reduce((s, x) => s + f(x), 0), r10 = (v) => Math.round(v / 10) * 10;
const dybT = (r) => (r.type === "bad" ? 2050 : 1550);

/** Hvilke rum hører til hvor? Alle rum kommer med. */
function fordel(rum) {
  const ned = [], op = [], bade = rum.filter((r) => r.type === "bad"), note = [];
  for (const r of rum) { if (r.type === "entre" || r.type === "gang") continue; if (OPHOLD.includes(r.type) || r.type === "toilet" || r.type === "bryggers" || r === bade[1]) ned.push(r); else op.push(r); }
  if (!ned.some((r) => r.type === "toilet" || r.type === "bad")) { ned.push({ navn: "Toilet", type: "toilet", m2: 2.5 }); note.push("Toilet i stueplan er lagt til, så man ikke skal op ad trappen"); }
  return { ned, op, note };
}
/** Rum → blokke i et bånd. Et vådrum og et bryggers/depot deler en søjle: vådrummet ved gangen, det andet bagved. */
function blokke(rum, soejler) {
  const B = [], v = rum.filter((r) => r.type === "toilet" || r.type === "bad"), s = rum.filter((r) => r.type === "bryggers" || r.type === "depot"); if (soejler) while (v.length && s.length) { const a = v.shift(), b = s.shift(); B.push({ r: a, bag: b, fast: a.type === "bad" ? 2300 : 1900 }); }
  for (const r of [...v, ...s]) B.push({ r, fast: FAST[r.type] }); for (const r of rum) if (!LILLE.includes(r.type)) B.push({ r, min: MIN[r.type] || 2300 }); return B;
}
/** Læg blokkene i et bånd. Køkkenet kommer ved siden af søjlen, så bryggerset får dør til det. null, hvis der ikke er plads. */
function baand(B, len, dyb) {
  const orden = { koekken: 1, alrum: 1, spisestue: 2, stue: 3, udestue: 4 }, L = [...B].sort((a, b) => (a.fast ? 0 : orden[a.r.type] || 5) - (b.fast ? 0 : orden[b.r.type] || 5) || (a.bag ? 1 : 0) - (b.bag ? 1 : 0)), fri = L.filter((b) => !b.fast), rest = len - sum(L, (b) => b.fast || b.min); if (rest < -1 || (!fri.length && Math.abs(rest) > 900)) return null;
  for (const [i, b] of L.entries()) if (b.bag && (dyb - dybT(b.r) < 1300 || !L[i + 1] || L[i + 1].bag)) return null; const m = sum(fri, (b) => b.r.m2), plads = len - sum(L, (b) => b.fast || 0); let w = L.map((b) => b.fast || Math.max(b.min, r10((plads * b.r.m2) / m)));
  if (!fri.length) w[w.length - 1] += rest; else { let over = sum(w, (v) => v) - len; for (let g = 0; g < 6 && Math.abs(over) > 1; g++) { const k = L.map((b, i) => i).filter((i) => !L[i].fast && (over < 0 || w[i] > L[i].min + 1)); for (const i of k) w[i] = Math.max(L[i].min, r10(w[i] - over / k.length)); over = sum(w, (v) => v) - len; } w[L.lastIndexOf(fri.at(-1))] -= over; }
  let p = fri.length ? 0 : Math.abs(rest) / 350; L.forEach((b, i) => { if (b.fast) { if (b.bag && !/koekken|alrum/.test(L[i + 1].r.type)) p += 0.25; return; } const f = Math.max(w[i], dyb) / Math.min(w[i], dyb); p += Math.max(0, f - 1.9) * 0.8; }); return { L, w, p };
}
/** Den bedste fordeling på to bånd: rummene skal ligne de ønskede størrelser. */
function bedste(B, lenN, lenS, dN, dS, ned) {
  let b0 = null; const n = B.length; if (n > 9) return null;
  for (let k = 0; k < 1 << n; k++) { const N = B.filter((_, i) => k & (1 << i)), S = B.filter((_, i) => !(k & (1 << i))); if (!S.length || (!N.length && ned)) continue; const a = N.length ? baand(N, lenN, dN) : { L: [], w: [], p: 0.5 }, b = a && baand(S, lenS, dS); if (!b) continue;
    const A = [...a.L.map((q, i) => [q, a.w[i] * dN]), ...b.L.map((q, i) => [q, b.w[i] * dS])].filter(([q]) => !q.fast), sk = A.length ? sum(A, ([, v]) => v) / sum(A, ([q]) => q.r.m2) : 1; let p = a.p + b.p + sum(A, ([q, v]) => Math.abs(Math.log(v / (q.r.m2 * sk)))) * 0.7 + (ned && N.some((q) => q.r.type === "stue") ? 0.4 : 0); if (!b0 || p < b0.p) b0 = { p, N: a, S: b }; }
  return b0;
}
/** Prøv én størrelse. L og D er mål mellem ydervæggenes midterlinjer. */
function laeg(F, L, dB) {
  const rest = L - ENT - SKAKT, op = [...F.op], bi = op.findIndex((r) => r.type === "bad"), foerst = bi >= 0 ? op.splice(bi, 1)[0] : null; let bed = null;
  for (let over = 0; over <= Math.min(2, Math.max(0, op.length - 1)); over++) { const O = [...op].sort((a, b) => b.m2 - a.m2), ned = O.splice(O.length - over, over), oppe = O.length ? bedste(blokke(O, false), rest, L, DA, dB, false) : null; if (!oppe) continue; for (const sj of [true, false]) { const nede = bedste(blokke([...F.ned, ...ned], sj), rest, L, DA, dB, true); if (nede) { const p = oppe.p + nede.p + over * 0.8; if (!bed || p < bed.p) bed = { p, nede, oppe, foerst, flyttet: over }; } } if (bed) break; }
  return bed && { ...bed, L, dB };
}

/**
 * rum = rumprogram ({ navn, m2, antal }), t = ydervæggens tykkelse, areal = m² pr. etage (udvendigt) eller bredde/dybde (udvendigt, mm).
 * → { m, note } eller null, hvis huset er for lille til en trappe og rummene.
 */
export function toEtager(rum, { t = 400, areal = 0, bredde = 0, dybde = 0, tag = "gable", haeldning = 25 } = {}) {
  const F = fordel(normalizeProgram({ rum }).rum), beds = F.op.length; if (!areal && !bredde) areal = Math.min(130, 58 + beds * 8);
  let best = null; const proev = (L, dB) => { if (dB < 2900 || dB > 6500 || L < ENT + SKAKT + 1300) return; const q = laeg(F, L, dB); if (!q) return; const forhold = (L + t) / (DA + GANG + dB + t), p = q.p + Math.abs(Math.log(Math.max(forhold, 0.01) / 1.15)) * 1.2; if (!best || p < best.p) best = { ...q, p }; };
  if (bredde && dybde) { proev(bredde - t, dybde - t - DA - GANG); if (!best) proev(dybde - t, bredde - t - DA - GANG); } else for (let dB = 2900; dB <= 6500; dB += 50) proev((areal * 1e6) / (DA + GANG + dB + t) - t, dB);
  if (!best) return null; const { L, dB } = best, Y1 = DA, Y2 = DA + GANG, D = Y2 + dB, note = [...F.note]; if (best.flyttet) note.push(`${best.flyttet} ${best.flyttet === 1 ? "værelse" : "værelser"} fra 1. sal ligger i stueplan, fordi der ikke var plads ovenpå`);
  const ydre = () => [[0, 0, L, 0], [L, 0, L, D], [L, D, 0, D], [0, D, 0, 0]].map(([x1, y1, x2, y2]) => ({ x1, y1, x2, y2, thickness: 300, type: "ext", openings: [] }));
  const plan = (nord, syd) => {
    const E = ydre(), I = [], labels = [], ind = (x1, y1, x2, y2) => { const w = { x1, y1, x2, y2, thickness: T, type: "int", openings: [] }; I.push(w); return w; }, pos = (w, x, y) => Math.round(Math.abs(w.y1 - w.y2) < 1 ? Math.abs(x - w.x1) : Math.abs(y - w.y1));
    const hul = (w, x, y, o) => { const p = pos(w, x, y); if (w.openings.every((q) => Math.abs(q.pos - p) >= (q.width + o.width) / 2 + 150)) { w.openings.push({ pos: p, ...o }); return true; } return false; }, doer = (b, x = {}) => ({ width: b, height: 2100, sill: 0, type: "door", ...x });
    const bagdoere = [], wN = ind(0, Y1, L, Y1), wS = ind(0, Y2, L, Y2);
    for (const [rk, nordlig] of [[nord, true], [syd, false]]) rk.forEach((r, i) => {
      const y0 = nordlig ? 0 : Y2, y1 = nordlig ? Y1 : D, kant = nordlig ? 0 : D, yv = nordlig ? E[0] : E[2], gv = nordlig ? wN : wS, gy = nordlig ? Y1 : Y2, mx = r.x + r.w / 2; if (i && !r.aaben) { const v = ind(r.x, y0, r.x, y1), foer = rk[i - 1]; if (/^(?:alrum|koekken|spisestue)$/.test(foer.type) && /^(?:stue|spisestue)$/.test(r.type)) hul(v, r.x, (y0 + y1) / 2, doer(Math.min(1800, y1 - y0 - 1200), { open: true })); }
      if (r.navn) labels.push({ x: r.label ?? mx, y: (y0 + y1) / 2, text: r.navn }); if (r.type === "skakt") { if (r.op) hul(gv, mx, gy, doer(840, { open: true })); return; }
      const stor = /^(?:stue|alrum|spisestue)$/.test(r.type), b = r.type === "entre" ? 1000 : stor ? 1200 : /^(?:bad|toilet|depot)$/.test(r.type) ? 800 : 900; for (const x of r.type === "entre" ? [mx] : [r.x + Math.min(r.w / 2, b / 2 + 350), mx]) if (hul(gv, x, gy, doer(b, stor || r.type === "entre" ? { open: true } : {}))) break;
      if (r.bag) { const yk = nordlig ? Y1 - dybT(r) : Y2 + dybT(r), nab = rk[i + 1]; ind(r.x, yk, r.x + r.w, yk); labels.at(-1).y = (yk + gy) / 2; labels.push({ x: mx, y: (yk + kant) / 2, text: r.bag.navn }); hul(yv, mx, kant, { width: 800, height: 900, sill: 1200, type: "window" }); if (nab) bagdoere.push([nab.x, (yk + kant) / 2]); return; }
      if (r.type === "entre") { hul(yv, mx, kant, doer(1000, { front: true })); return; }
      if (/^(?:bad|toilet)$/.test(r.type)) { hul(yv, mx, kant, { width: 600, height: 600, sill: 1500, type: "window" }); return; }
      const net = ((r.w - T) * (y1 - y0 - T)) / 1e6; if (/^(?:stue|alrum|udestue)$/.test(r.type)) hul(yv, mx, kant, { width: 1800, height: 2100, sill: 0, type: "window", terrasse: true });
      // Mindst 10 % glas af gulvet: først i langsiden, så i gavlen
      const rude = { width: 1200, height: 1200, sill: 900, type: "window" }, har = () => (/^(?:stue|alrum|udestue)$/.test(r.type) ? 3 : 0); let mangl = Math.max(1, Math.ceil((net * 0.1 - har()) / 1.15)); if (/^(?:bryggers|depot)$/.test(r.type)) mangl = 1;
      const n = har() ? 2 : Math.min(mangl, Math.max(1, Math.floor(r.w / 1700))), smal = r.w < 1700; for (let k = 1; k <= n && mangl > 0; k++) if (hul(yv, r.x + (r.w * (har() ? (k === 1 ? 0.2 : 0.8) : k / (n + 1))), kant, smal ? { ...rude, width: 800 } : rude) ) mangl--;
      for (const [x, g] of [[0, E[3]], [L, E[1]]]) if (mangl > 0 && (x ? Math.abs(r.x + r.w - L) < 1 : r.x < 1) && !/bryggers|depot/.test(r.type)) for (const f of mangl > 1 ? [0.3, 0.7] : [0.5]) if (hul(g, x, y0 + (y1 - y0) * f, rude)) mangl--;
    });
    for (const [x, y] of bagdoere) { const w = I.find((q) => Math.abs(q.x1 - x) < 1 && Math.abs(q.x2 - x) < 1 && Math.min(q.y1, q.y2) <= y && Math.max(q.y1, q.y2) >= y); if (w) hul(w, x, y, doer(800)); }
    hul(E[1], L, (Y1 + Y2) / 2, { width: 600, height: 1200, sill: 900, type: "window" }); for (const w of [...E, ...I]) w.openings.sort((a, b) => a.pos - b.pos); return { E, I, labels };
  };
  const raekke = ({ L: l, w }, x0) => { let x = x0; return l.map((b, i) => { const q = { ...b.r, bag: b.bag, x, w: w[i] }; x += w[i]; return q; }); }, xR = ENT + SKAKT;
  // Vægge, der ikke skal med: mellem entré og trappe nede er der åbent
  const nede = plan([{ navn: "Entré", type: "entre", x: 0, w: ENT }, { type: "skakt", x: ENT, w: SKAKT, aaben: true }, ...raekke(best.nede.N, xR)], raekke(best.nede.S, 0));
  const oppe = plan([{ navn: best.foerst?.navn || "Depot", type: best.foerst?.type || "depot", x: 0, w: ENT }, { navn: "Trappe", type: "skakt", x: ENT, w: SKAKT, op: true }, ...raekke(best.oppe.N, xR)], raekke(best.oppe.S, 0));
  if (!best.oppe.N.L.length) { oppe.labels.push({ x: (xR + L) / 2, y: Y1 / 2, text: "Repos" }); oppe.I.push({ x1: xR, y1: 0, x2: xR, y2: Y1, thickness: T, type: "int", openings: [] }); oppe.I[0].openings.push({ pos: Math.round((xR + L) / 2), ...{ width: 1200, height: 2100, sill: 0, type: "door", open: true } }); oppe.I[0].openings.sort((a, b) => a.pos - b.pos); }
  if (!best.foerst) note.push("Et lille rum over entréen er tegnet som depot"); for (const e of [nede, oppe]) e.labels.push({ x: L * 0.72, y: (Y1 + Y2) / 2, text: "Gang" });
  const trappe = { id: "trappe1", type: "trappe", x: ENT + SKAKT / 2, y: DA - T / 2 - LOEB / 2, w: 900, d: LOEB, rot: 0 };
  const m = { units: "mm", wallHeight: H, floors: 2, walls: [...nede.E, ...nede.I], roof: { type: tag, pitch: haeldning, overhang: 400, ridgeAxis: L >= D ? "x" : "y" }, slab: true, labels: nede.labels, items: [trappe], levels: { 1: { ext: oppe.E.map((w) => w.openings), walls: oppe.I, labels: oppe.labels, items: [] } } };
  const n = stairSteps(H + 300); note.push(`Lige trappe med ${n} trin på ${String(Math.round((H + 300) / n / 10) / 1).replace(".", ",")} cm`);
  // Stuen med terrassedør skal ligge mod syd og entréen mod nord
  const st = nede.labels.find((l) => /stue/i.test(l.text)); return { m: st && st.y > D / 2 ? { ...vendNS(m), rooms: undefined } : m, note };
}

/** Garagen er kun én etage høj, og ovenpå skal vinduerne blive på de rigtige vægge, når ydervæggene har fået nye numre. */
export function garageLav(foer, efter) {
  if (!(foer.floors > 1)) return efter; const ny = efter.walls.filter((w) => w.gar === "ny"); if (!ny.length) return efter; const F = efter.walls.find((w) => w.gar === "faelles"), xs = [...ny.flatMap((w) => [w.x1, w.x2]), F.x1], ys = ny.flatMap((w) => [w.y1, w.y2]);
  const gl = foer.walls.filter((w) => w.type !== "int"), nye = efter.walls.filter((w) => w.type !== "int"), ens = (a, b) => ["x1", "y1", "x2", "y2"].every((k) => Math.abs(a[k] - b[k]) < 2), levels = {};
  const io = foer.walls.filter((w) => w.type !== "int").findIndex((w) => F.orig && ens(w, F.orig)); if (io >= 0) F.oppe = Object.fromEntries(Object.entries(foer.levels || {}).map(([k, lv]) => [k, lv?.ext?.[io] || null]));
  for (const [k, lv] of Object.entries(foer.levels || {})) levels[k] = lv?.ext ? { ...lv, ext: nye.map((w) => { const i = gl.findIndex((q) => ens(q, w)); return i < 0 ? [] : lv.ext[i] || []; }) } : lv;
  return { ...efter, levels, roofParts: [...(efter.roofParts || []).filter((r) => !r.gar), { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys), type: "flat", tilbyg: true, gar: true }] };
}
/** Garagen er fjernet igen: vinduerne ovenpå kommer tilbage på deres vægge. */
export function garageVaek(foer, efter) {
  if (!efter.roofParts && !efter.levels) return efter; const F = foer.walls.find((w) => w.gar === "faelles"), gl = foer.walls.filter((w) => w.type !== "int"), nye = efter.walls.filter((w) => w.type !== "int"), ens = (a, b) => ["x1", "y1", "x2", "y2"].every((k) => Math.abs(a[k] - b[k]) < 2), levels = {};
  for (const [k, lv] of Object.entries(efter.levels || {})) levels[k] = lv?.ext ? { ...lv, ext: nye.map((w) => { const i = gl.findIndex((q) => ens(q, w)); return i >= 0 ? lv.ext[i] || [] : (F?.orig && ens(F.orig, w) && F.oppe?.[k]) || []; }) } : lv;
  const r = { ...efter, ...(efter.levels ? { levels } : {}), roofParts: (efter.roofParts || []).filter((q) => !q.gar) }; if (!r.roofParts.length) delete r.roofParts; return r;
}
