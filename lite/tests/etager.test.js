import test from "node:test";
import assert from "node:assert/strict";
import { stacked, floorsOf, estimate, mesh3d, openingColumns, DECK } from "../cad.js";

const box = (floors) => ({ wallHeight: 2600, floors, roof: { type: "gable", pitch: 30, overhang: 400 }, walls: [
  { x1: 0, y1: 0, x2: 10000, y2: 0, thickness: 300, type: "ext", openings: [{ pos: 2000, width: 1200, height: 1200, sill: 900, type: "window" }, { pos: 6000, width: 1000, height: 2100, sill: 0, type: "door" }] },
  { x1: 10000, y1: 0, x2: 10000, y2: 8000, thickness: 300, type: "ext" }, { x1: 10000, y1: 8000, x2: 0, y2: 8000, thickness: 300, type: "ext" }, { x1: 0, y1: 8000, x2: 0, y2: 0, thickness: 300, type: "ext" }] });

test("ét plan er uændret, og antal etager holdes mellem 1 og 3", () => {
  const m = box(1); assert.equal(stacked(m), m); assert.equal(floorsOf({}), 1); assert.equal(floorsOf({ floors: 9 }), 3);
});
test("to etager: fuld facadehøjde, vinduer gentaget ovenpå, døre bliver til vinduer", () => {
  const s = stacked(box(2)); assert.equal(s.wallHeight, 2600 * 2 + DECK); assert.equal(s.floorHeight, 2600);
  const o = s.walls[0].openings; assert.equal(o.length, 4);
  const up = o.filter((x) => x.floor === 1); assert.equal(up.length, 2); assert.ok(up.every((x) => x.type === "window" && x.sill >= 2600 + DECK + 900));
  assert.equal(stacked(s), s, "stables ikke to gange");
});
test("arealer: etageareal fordobles, bebygget areal gør ikke, og der er flere vinduer", () => {
  const a = estimate(box(1)), b = estimate(box(2));
  assert.equal(b.footprintArea, a.footprintArea); assert.equal(b.floorArea, a.footprintArea * 2); assert.equal(b.floors, 2);
  assert.equal(b.windows, a.windows + 2); assert.ok(b.extWallArea > a.extWallArea * 1.8);
});
test("vinduer over hinanden samles i én søjle, så væggen ikke dækker dem", () => {
  const cols = openingColumns(stacked(box(2)).walls[0].openings); assert.equal(cols.length, 2); assert.ok(cols.every((c) => c.gaps.length === 2 && c.gaps[0].z1 <= c.gaps[1].z0));
  const one = mesh3d(box(1)), two = mesh3d(box(2)), top = (me) => Math.max(...me.vertices.map((v) => v[2]));
  assert.ok(top(two) - top(one) > 2600, "taget ligger en etage højere");
});
