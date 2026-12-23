import test from "node:test";
import assert from "node:assert/strict";
import { stacked, mesh3d, estimate, DECK } from "../cad.js";
import { levelView, mergeLevel, levelName } from "../levels.js";

const house = () => ({ wallHeight: 2600, floors: 2, roof: { type: "gable", pitch: 30, overhang: 400 }, labels: [{ x: 2000, y: 2000, text: "Stue" }], items: [{ type: "sofa", x: 1, y: 1 }], walls: [
  { x1: 0, y1: 0, x2: 10000, y2: 0, thickness: 300, type: "ext", openings: [{ pos: 2000, width: 1200, height: 1200, sill: 900, type: "window" }, { pos: 6000, width: 1000, height: 2100, sill: 0, type: "door" }] },
  { x1: 10000, y1: 0, x2: 10000, y2: 8000, thickness: 300, type: "ext" }, { x1: 10000, y1: 8000, x2: 0, y2: 8000, thickness: 300, type: "ext" }, { x1: 0, y1: 8000, x2: 0, y2: 0, thickness: 300, type: "ext" },
  { x1: 5000, y1: 0, x2: 5000, y2: 8000, thickness: 108, type: "int", openings: [{ pos: 4000, width: 900, height: 2100, sill: 0, type: "door" }] }] });

test("etageplan: stuen er huset selv, 1. sal arver vægge og får vinduer i stedet for døre", () => {
  const m = house(); assert.equal(levelView(m, 0), m); assert.equal(levelName(0), "Stue"); assert.equal(levelName(1), "1. sal");
  const v = levelView(m, 1); assert.equal(v.walls.length, 5); assert.equal(v.floors, undefined); assert.equal(v.items.length, 0);
  assert.ok(v.walls[0].openings.every((o) => o.type === "window")); assert.equal(v.walls[0].openings[1].sill, 900);
});
test("rettelser på 1. sal gemmes for sig og ændrer ikke stueplanet", () => {
  const m = house(), v = levelView(m, 1);
  v.walls = v.walls.filter((w) => w.type !== "int").concat([{ x1: 0, y1: 4000, x2: 10000, y2: 4000, thickness: 108, type: "int" }]);
  v.walls[0].openings = [{ pos: 5000, width: 2000, height: 1200, sill: 900, type: "window" }]; v.labels = [{ x: 1, y: 1, text: "Soveværelse" }];
  const out = mergeLevel(m, 1, v);
  assert.equal(out.walls.length, 5); assert.equal(out.walls[0].openings.length, 2, "stueplanets åbninger er urørte");
  assert.equal(out.levels[1].walls.length, 1); assert.equal(out.levels[1].ext[0].length, 1); assert.equal(levelView(out, 1).labels[0].text, "Soveværelse");
});
test("3D og mængder bruger etagens egen plan", () => {
  const m = house(), v = levelView(m, 1); v.walls[0].openings = [];
  const out = mergeLevel(m, 1, { ...v, walls: v.walls.filter((w) => w.type !== "int") });
  const s = stacked(out); assert.equal(s.walls[0].openings.length, 2, "ingen vinduer ovenpå i den væg");
  assert.equal(s.walls.filter((w) => w.type === "int").length, 1, "1. sal har ingen indervægge");
  const s0 = stacked(m), up = s0.walls.find((w) => w.type === "int" && w.floor === 1); assert.equal(up.z0, 2600 + DECK); assert.equal(up.h, 2600);
  const zs = mesh3d(m).vertices.map((p) => p[2]); assert.ok(Math.max(...zs) > 5500);
  assert.ok(estimate(m).intWallArea > estimate(out).intWallArea, "færre indervægge giver mindre vægareal");
});
test("flyttes en ydervæg på 1. sal, beholdes husets ydervægge", () => {
  const m = house(), v = levelView(m, 1); v.walls[0] = { ...v.walls[0], x2: 12000 };
  const out = mergeLevel(m, 1, v); assert.equal(out.walls[0].x2, 10000); assert.equal(out.levels[1].ext, undefined);
});
