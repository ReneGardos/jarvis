import test from "node:test";
import assert from "node:assert/strict";
import * as B from "../bue-vaeg.js";
import { friLoop, friTag, tagKanter } from "../fri-form.js";
import { estimate, floorsOf, mesh3d, stacked, validateModel } from "../cad.js";
import { applyBuild } from "../cad-build.js";
import { detectRooms, sheetSVG } from "../cad-plan.js";
import { deckPlates, levelView, mergeLevel } from "../levels.js";
import { drawingSet } from "../tegningssaet.js";
import { rafters } from "../konstruktion.js";
import { toBIM, fromIFC } from "../bim.js";
import { dxfToModel } from "../dxf-import.js";
import { looksLikeEdit } from "../cad-ops.js";
import { skraaFraTekst } from "../skraa-ord.js";
const near = (a, b, t, s = "") => assert.ok(Math.abs(a - b) <= t, `${s} ${a} ≠ ${b}`), w = (x1, y1, x2, y2, openings = [], type = "ext") => ({ x1, y1, x2, y2, type, thickness: type === "ext" ? 300 : 108, openings }), vin = (pos, width = 1200) => ({ type: "window", pos, width, height: 1200, sill: 900 });
const hus = (x = {}) => ({ units: "mm", wallHeight: 2500, slab: true, roof: { type: "gable", pitch: 30, overhang: 400 }, labels: [{ x: 2500, y: 3500, text: "Stue" }, { x: 9000, y: 3500, text: "Værelse" }], items: [], walls: [w(0, 0, 12000, 0, [vin(2500), { type: "door", pos: 9000, width: 900, height: 2100, sill: 0 }]), w(12000, 0, 12000, 7000), w(12000, 7000, 0, 7000, [vin(3000)]), w(0, 7000, 0, 0), w(6500, 0, 6500, 7000, [], "int")], ...x });
const seg = (r, h) => { const v = 2 * Math.acos((r - h) / r); return (r * r * (v - Math.sin(v))) / 2 / 1e6; };

test("buens geometri: gennem tre punkter, begge veje, også over en halvcirkel", () => {
  for (const pil of [300, -1500, 4900, -6000]) { const M = B.bueMaal([0, 0], [10000, 0], pil), v = M.a0 + M.v / 2; near(M.c[1] + M.r * Math.sin(v), pil, 0.5); near(M.c[0] + M.r * Math.cos(M.a0 + M.v), 10000, 0.5); near(B.pilGennem([0, 0], [10000, 0], [M.c[0] + M.r * Math.cos(M.a0 + M.v * 0.3), M.c[1] + M.r * Math.sin(M.a0 + M.v * 0.3)]), pil, 1); }
  assert.equal(B.bueMaal([0, 0], [5000, 0], 0), null);
});
test("bøj en væg: areal følger buen, vinduer får plane stykker, og den kan rettes og gøres lige igen", () => {
  const m = hus(), a = B.goerBuet(m, 3, 1500, -1), G = B.bueGruppe(a.m, a.id); near(estimate(a.m).footprintArea, 84 + seg(G.B.r, 1500), 0.5); assert.ok(validateModel(a.m).ok);
  const r = B.goerBuet(m, 2, 800, -1), W = r.m.walls.filter((q) => q.bue), o = W.find((q) => q.openings.length); assert.equal(r.tabt, 0); assert.ok(Math.hypot(o.x2 - o.x1, o.y2 - o.y1) > 1200); const n = B.retBue(r.m, r.id, -1600); near(Math.abs(B.bueGruppe(n.m, r.id).pil), 1600, 30); assert.equal(B.bueGruppe(n.m, r.id).ops.length, 1); assert.deepEqual(B.retBue(n.m, r.id, 0).m.walls[2].openings.map((q) => Math.round(q.pos / 20)), [150]); assert.equal(B.sletBue(r.m, r.id).walls.length, 4); assert.equal(m.walls.length, 5);
  const v = B.vindueIBue(a.m, a.id, 1000), v2 = B.vindueIBue(v, a.id, 1000); assert.equal(B.bueGruppe(v2, a.id).ops.length, 2); assert.throws(() => B.vindueIBue(a.m, a.id, 9000), /bredere/); const s = B.goerBuet(m, 0, 1000, -1), q = s.m.walls.find((x) => x.type === "int"); assert.ok(q.y1 < -900 && q.y1 > -1000, "skillevæggen når ud til buen"); assert.equal(detectRooms(s.m).length, 2); near(B.retBue(s.m, s.id, 0).m.walls.find((x) => x.type === "int").y1, 0, 1);
});
test("rund ende: kegleformet tag uden grater mellem stykkerne, spær, rum, ark, BIM", () => {
  let m = B.goerBuet(hus(), 1, 3400, -1).m; const T = friTag(m, 2500, 400), K = tagKanter(T); assert.ok(friLoop(m)); assert.ok((K.hip || []).length <= 2, `${(K.hip || []).length} grater`); assert.equal(T.gavle.size, 1); { const b = applyBuild(m, {}); m = b.m || b; } near(detectRooms(m).find((r) => r.name === "Værelse").area, 0, 200); assert.ok(rafters(m).dele[0].fag > 20);
  const S = drawingSet(m, { images: false }); assert.ok(!S.ark.some((a) => /NaN|undefined/.test(a.svg)), "NaN"); assert.ok(!S.mangler.some((x) => /spær|tagplan/i.test(x)), S.mangler.join()); assert.match(sheetSVG(m), /R 3,50 m · bue/); near(fromIFC(toBIM(m)).m.walls.length, m.walls.length, 0); assert.ok(mesh3d(m).vertices.flat().every(Number.isFinite));
});
test("to etager: vinduerne på første sal følger med, når en væg bliver buet, får karnap eller skåret hjørne", () => {
  const m = hus({ floors: 2 }); m.levels = { 1: { ext: [[vin(2500), vin(5000)], [], [vin(6000, 1500)], []], walls: [], labels: [], items: [] } }; const n1 = (q) => levelView(q, 1).walls.filter((x) => x.type !== "int");
  const b = B.goerBuet(m, 2, 700, -1).m; assert.equal(b.levels[1].ext.length, b.walls.filter((x) => x.type !== "int").length); const o = n1(b).flatMap((x) => x.openings.map((q) => ({ x: x.x1 + (x.x2 - x.x1) * (q.pos / Math.hypot(x.x2 - x.x1, x.y2 - x.y1)), y: x.y1 }))); assert.ok(o.some((q) => Math.abs(q.x - 6000) < 300 && q.y > 6900), JSON.stringify(o));
  const k = skraaFraTekst("sæt en karnap på stuen mod syd 2,5 m bred", { ...m, walls: m.walls.map((x, i) => (i ? x : { ...x, openings: [] })), levels: { 1: { ...m.levels[1], ext: [[], [], [vin(6000, 1500)], []] } } }); assert.ok(k.changed, k.tekst); assert.equal(k.m.levels[1].ext.length, 8); near(k.m.levels[1].ext[6][0].pos, 6000, 1); assert.equal(floorsOf(k.m), 2); near(estimate(k.m).footprintArea, 84 + 0.9 * (2.5 - 0.75), 0.15); assert.ok(friTag(stacked(k.m), 5300, 400)); near(deckPlates(k.m)[0].rects.reduce((s, r) => s + ((r.x1 - r.x0) * (r.y1 - r.y0)) / 1e6, 0), 84 + 0.9 * 1.75, 0.4);
  const h = skraaFraTekst("skær hjørnet mod nordøst af med 1,5 m", m); assert.ok(h.changed, h.tekst); assert.equal(h.m.levels[1].ext.length, 5); near(h.m.levels[1].ext[2][0].pos, 4500, 1); const e = levelView(h.m, 1); assert.equal(mergeLevel(h.m, 1, e).levels[1].ext.length, 5);
});
test("med ord: buet væg, rund karnap, rundt hjørne – og andet lades i fred", () => {
  const m = hus(), t = (s) => { const r = skraaFraTekst(s, m); assert.ok(r?.changed, `${s}: ${r?.tekst}`); assert.ok(friLoop(r.m), s); assert.ok(looksLikeEdit(s, m), s); return r; }; const a = t("gør væggen mod øst buet med 1,5 m"); assert.match(a.tekst, /Radius 4,83 m/); assert.ok(skraaFraTekst("gør den buede væg lige igen", a.m).m.walls.length === 5); near(estimate(t("gør væggen mod vest buet 1 m indad").m).footprintArea, 84 - seg((49 / 4 + 1) / 2 * 1000, 1000), 0.3);
  const k = t("sæt en rund karnap på værelset mod nord, 3 m bred og 1 m dyb"); assert.equal(k.m.walls.filter((x) => x.bue).flatMap((x) => x.openings).length, 3); near(estimate(t("rund hjørnet mod nordøst af med 2 m").m).footprintArea, 84 - (4 - Math.PI), 0.12);
  for (const s of ["hvad er en buet væg?", "gør stuen større", "sæt et rundt bord i stuen", "mal væggen rød"]) assert.equal(skraaFraTekst(s, m), null, s);
});
test("DXF: to buer med samme centrum bliver til en buet væg, der lukker huset", () => {
  const L = [], LN = (...p) => L.push(`0\nLINE\n8\nA-WALL\n10\n${p[0]}\n20\n${p[1]}\n11\n${p[2]}\n21\n${p[3]}\n`), AR = (r) => L.push(`0\nARC\n8\nA-WALL\n10\n8000\n20\n3000\n40\n${r}\n50\n270\n51\n90\n`); LN(0, 0, 8000, 0); LN(300, 300, 8000, 300); LN(0, 6000, 8000, 6000); LN(300, 5700, 8000, 5700); LN(0, 0, 0, 6000); LN(300, 300, 300, 5700); AR(3000); AR(2700);
  const r = dxfToModel(`0\nSECTION\n2\nHEADER\n9\n$INSUNITS\n70\n4\n0\nENDSEC\n0\nSECTION\n2\nENTITIES\n${L.join("")}0\nENDSEC\n0\nEOF\n`), G = B.bueGruppe(r.model, r.model.walls.find((q) => q.bue)?.bue.id); assert.ok(G); near(G.B.r, 2850, 15); assert.ok(friLoop(r.model), JSON.stringify(r.model.walls.map((q) => [q.x1, q.y1, q.x2, q.y2].map(Math.round)))); near(estimate(r.model).footprintArea, 7.85 * 5.7 + (Math.PI * 2.85 ** 2) / 2, 0.7); assert.ok(!(r.model.detalje || []).some((e) => e.k === "bue"));
});
