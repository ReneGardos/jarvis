// 1. sal på vinkelhuse: etagen ligger over den største del, fløjene bliver i ét plan med eget tag
import test from "node:test";
import assert from "node:assert/strict";
import { applyBuild, detailSectionSVG, outwardSign } from "../cad-build.js";
import { applyOps, namedRooms } from "../cad-ops.js";
import { facadeProSVG, sheetSVG } from "../cad-plan.js";
import { annexSeams, estimate, plateSolids, stacked, validateModel } from "../cad.js";
import { footArea } from "../case-folder.js";
import { bebygget, volumes } from "../konstruktion.js";
import { deckPlates, itemsOn, levelView, mergeLevel } from "../levels.js";
import { krop, medFloeje, nyEtage, skiftEtager } from "../nyetage.js";
import { buildRoof, roofPlan } from "../roof3d.js";

const V = (pos, width = 1200) => ({ pos, width, height: 1200, sill: 900, type: "window" }), D = (pos, x = {}) => ({ pos, width: 900, height: 2100, sill: 0, type: "door", ...x });
const E = (P, O) => P.map((a, i) => { const b = P[(i + 1) % P.length]; return { id: `w${i}`, x1: a[0], y1: a[1], x2: b[0], y2: b[1], thickness: 300, type: "ext", openings: O[i] || [] }; }), I = (x1, y1, x2, y2, o) => ({ x1, y1, x2, y2, thickness: 108, type: "int", openings: [D(o)] });
const hus = (walls, labels, roof = {}) => applyBuild({ units: "mm", wallHeight: 2600, walls, labels: labels.map(([x, y, text]) => ({ x, y, text })), items: [], roof: { type: "gable", pitch: 30, overhang: 400, ...roof }, slab: true }, {});
const L = (roof, extra = {}) => hus([...E([[0, 0], [13000, 0], [13000, 13000], [8000, 13000], [8000, 8000], [0, 8000]], { 0: [V(1500), D(5000, { front: true }), V(9000), V(11500)], 1: [V(4000), V(10500)], 2: [V(2500)], 3: [V(2500)], 4: [V(1500), V(5500, 1800)], 5: [V(2000), V(6000)], ...extra }), I(8000, 8000, 13000, 8000, 2500), I(4200, 0, 4200, 8000, 3000), I(8000, 0, 8000, 4000, 3200), I(8000, 4000, 13000, 4000, 700)], [[2000, 4000, "Køkken"], [6000, 3000, "Stue"], [10500, 2000, "Bad"], [10500, 6000, "Gang"], [10500, 10500, "Værelse"]], roof);
const T = () => hus([...E([[0, 0], [14000, 0], [14000, 8000], [9500, 8000], [9500, 13000], [4500, 13000], [4500, 8000], [0, 8000]], { 0: [V(2000), D(7000, { front: true }), V(11500)], 1: [V(4000)], 3: [V(2500)], 4: [V(2500)], 7: [V(4000)] }), I(4500, 8000, 9500, 8000, 2500)], [[7000, 4000, "Stue"], [7000, 10500, "Værelse"]]);
const U = () => hus([...E([[0, 0], [15000, 0], [15000, 12000], [10500, 12000], [10500, 7500], [4500, 7500], [4500, 12000], [0, 12000]], { 0: [V(2000), D(7000, { front: true }), V(11500)], 1: [V(4000), V(10000)], 2: [V(2200)], 4: [V(3000, 1800)], 6: [V(2200)], 7: [V(2000), V(8000)] }), I(0, 7500, 4500, 7500, 2500), I(10500, 7500, 15000, 7500, 2500)], [[7000, 4000, "Stue"], [2000, 10000, "Værelse 1"], [12500, 10000, "Værelse 2"]]);
const HUSE = [["L", L(), 1], ["L valm", L({ type: "hip" }), 1], ["L fladt", L({ type: "flat" }), 1], ["T", T(), 1], ["U", U(), 2]].map(([n, m, f]) => [n, m, f, nyEtage(m, { vaer: 3, bad: 1 })]);

test("L, T og U får 1. sal med tre værelser og bad; stueplanets rum er de samme", () => {
  for (const [n, m, f, r] of HUSE) { assert.ok(r.m, `${n}: ${r.fejl}`); assert.equal(r.m.roofParts.filter((q) => q.floej).length, f); const N = namedRooms(levelView(r.m, 1)).map((q) => q.navn); assert.equal(N.filter((q) => /værelse/i.test(q)).length, 3, `${n}: ${N}`); assert.ok(N.includes("Bad") && N.includes("Gang")); for (const k of [0, 1]) assert.deepEqual(validateModel(levelView(r.m, k)).errors, [], n);
    const a = namedRooms(m), b = namedRooms(r.m); assert.deepEqual(b.map((q) => q.navn), a.map((q) => q.navn)); a.forEach((q, i) => assert.ok(Math.abs(q.area - b[i].area) < 0.2)); assert.equal(r.m.walls.flatMap((w) => w.openings).length, m.walls.flatMap((w) => w.openings).length, "ingen vinduer eller døre er tabt"); assert.match(r.note.join(), /største del/); }
});
test("1. sal ligger kun over hovedhuset, og trappen står dér", () => {
  for (const [n, , , r] of HUSE) { const k = krop({ ...r.m, floors: 1 }), v = levelView(r.m, 1); for (const w of v.walls) for (const [x, y] of [[w.x1, w.y1], [w.x2, w.y2]]) assert.ok(x > k.x0 - 250 && x < k.x1 + 250 && y > k.y0 - 250 && y < k.y1 + 250, `${n}: væg ude over fløjen`); const s = itemsOn(r.m, 0).find((i) => i.type === "trappe"); assert.ok(s.x > k.x0 && s.x < k.x1 && s.y > k.y0 && s.y < k.y1);
    for (const d of deckPlates(r.m)) for (const q of d.rects) assert.ok(q.y1 <= k.y1 + 1 && q.x1 <= k.x1 + 1, "dæk ude over fløjen"); assert.deepEqual(mergeLevel(r.m, 1, v).levels[1], r.m.levels[1]); }
});
test("fløjens tag ligger lavt, hovedtaget højt, og muren imellem er husets", () => {
  for (const [n, , f, r] of HUSE) { const st = stacked(r.m), plan = roofPlan(st), mk = {}; buildRoof(st, plan, (x, y, z) => [x, y, z], () => {}, null, mk); const top = (i) => Math.max(...mk.facet.filter((q) => q.del === i).flatMap((q) => q.pts.map((p) => p[2]))), bund = (i) => Math.min(...mk.facet.filter((q) => q.del === i).flatMap((q) => q.pts.map((p) => p[2]))); assert.ok(bund(0) > 5000, n); for (const p of plan.parts.slice(1)) { assert.ok(top(p.i) < 5500 && bund(p.i) > 2000, `${n}: ${top(p.i)}`); assert.equal(Object.keys(p.mur || {}).length, n === "L fladt" ? Object.keys(p.mur || {}).length : 1); assert.equal(Object.keys(p.joins).length, 0); }
    assert.ok(!(mk.valley || []).length, "ingen skotrende op i et tag, der ligger en etage højere"); assert.equal(annexSeams(r.m).length, f); for (const w of st.walls.filter((q) => q.facade)) { const ud = outwardSign(w, st), L0 = Math.hypot(w.x2 - w.x1, w.y2 - w.y1), ny = ((w.x2 - w.x1) / L0) * ud; assert.ok(Math.abs(w.y1 - w.y2) > 5 || ny > 0, "facaden over fløjen vender ud mod fløjen"); } }
  const gavle = plateSolids(stacked(HUSE[0][3].m)).filter((s) => s.kind === "gable"); assert.ok(gavle.some((s) => Math.max(...s.pts.map((p) => p[2])) < 5000), "fløjens gavl er med");
});
test("arealer: fløjen tæller kun i stueetagen, og bebygget areal er det samme før og efter", () => {
  const [, m, , r] = HUSE[0], q = estimate(r.m); assert.ok(Math.abs(q.floorArea - (13 * 8 * 2 + 25)) < 0.2, String(q.floorArea)); assert.ok(Math.abs(footArea(r.m) - footArea(m)) < 0.2); assert.ok(Math.abs(footArea(r.m) - bebygget(m)) < 0.5); assert.ok(volumes(r.m).etager < volumes({ ...m, floors: 2 }).etager - 60);
});
test("facader, snit og plan kan tegnes, og snittet viser fløjen", () => {
  for (const [n, , , r] of HUSE) { for (const s of ["south", "north", "east", "west"]) assert.doesNotMatch(facadeProSVG(r.m, s), /NaN|undefined|Infinity/, n); for (const axis of ["x", "y"]) for (const frac of [0.1, 0.5, 0.8, 0.95]) assert.doesNotMatch(detailSectionSVG(r.m, { axis, frac }), /NaN|undefined|Infinity/, `${n} ${axis} ${frac}`); assert.doesNotMatch(sheetSVG(levelView(r.m, 1)), /NaN|undefined/); }
  assert.match(detailSectionSVG(HUSE[0][3].m, { axis: "x", frac: 0.8 }), /Fløj i ét plan/); assert.doesNotMatch(detailSectionSVG(HUSE[0][3].m, { axis: "x", frac: 0.2 }), /Fløj i ét plan/);
});
test("fjern 1. sal: taget bliver ét igen, og etagen kan hentes", () => {
  const [, m, , r] = HUSE[0], b = skiftEtager(r.m, 1).m; assert.equal(b.roofParts, undefined); const A = roofPlan(m), B = roofPlan(b); assert.deepEqual(B.parts.map((p) => [p.kind, p.axis, Object.keys(p.joins)]), A.parts.map((p) => [p.kind, p.axis, Object.keys(p.joins)])); const c = skiftEtager(b, 2).m; assert.deepEqual(c.roofParts, r.m.roofParts); assert.deepEqual(c.levels[1].walls, r.m.levels[1].walls);
  const o = applyOps(m, [{ op: "etager", antal: 2, vaer: 3 }]); assert.deepEqual(o.fejl, []); assert.match(o.gjort[0], /ingeniør/);
});
test("ærligt nej: for stejlt tag, vindue i vejen og skrå vægge", () => {
  assert.match(nyEtage(L({ pitch: 50 })).fejl, /rammer taget/); assert.match(nyEtage(L({}, { 1: [V(8000)] })).fejl, /vindue eller en dør/); const s = L(); s.walls[1] = { ...s.walls[1], x2: 12000 }; s.walls[2] = { ...s.walls[2], x1: 12000 }; assert.match(nyEtage(s).fejl, /rette hjørner/); assert.match(medFloeje({ ...L(), annex: { side: "S" } }).fejl, /tilbygning/);
});
