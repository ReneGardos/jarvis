import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../holo-edit.js";
import { demoHouse, bounds, wallGeom } from "../cad.js";

test("hologram-redigering: væg ud/ind, træk, åbninger, tag og højde", () => {
  const m = demoHouse(), b0 = bounds(m);
  const i = m.walls.findIndex((w) => w.type !== "int" && Math.abs(w.y1 - w.y2) < 1 && Math.abs(w.y1 - b0.minY) < 1);
  const m1 = E.nudgeWall(m, i, 1000), b1 = bounds(m1);
  assert.equal(Math.round(b1.d - b0.d), 1000, "væggen gik 1 m ud");
  const m2 = E.nudgeWall(m1, i, -1000); assert.equal(Math.round(bounds(m2).d), Math.round(b0.d));
  const m3 = E.dragWall(m, i, 333, -1220); assert.equal(Math.round(bounds(m3).d - b0.d), 1200, "kun vinkelret del, snappet til 50 mm");
  const free = m.walls.findIndex((w) => w.type !== "int" && !(w.openings || []).length && wallGeom(w).len > 2500);
  const k = free >= 0 ? free : i, n0 = (m.walls[k].openings || []).length;
  const m4 = E.insertOpening(m, k, "window"); assert.equal(m4.walls[k].openings.length, n0 + 1);
  const j = m4.walls[k].openings.findIndex((o) => o.type === "window"), w0 = m4.walls[k].openings[j].width;
  const m5 = E.resizeOpening(m4, k, j, 400); assert.ok(m5.walls[k].openings[j].width >= w0);
  assert.equal(E.removeSelected(m5, { kind: "opening", i: k, j }).walls[k].openings.length, n0);
  assert.equal(E.nextRoof({ roof: { type: "gable" } }).roof.type, "hip");
  assert.equal(E.nextRoof({ roof: { type: "flat" } }).roof.type, "gable");
  assert.equal(E.setWallHeight(m, 9000).wallHeight, 4500);
  assert.match(E.describe(m, { kind: "wall", i }), /Ydervæg \d+,\d m/);
  assert.match(E.describe(m, { kind: "roof" }), /tag|Fladt|Ensidigt/i);
});

import { explodeOffsets, tiltParallax, roomTags } from "../holo-cad.js";
test("hologram 3D: adskil, vip og rumetiketter", () => {
  assert.deepEqual(explodeOffsets(0), { slab: -0, wall: 0, openings: 0, rooms: -0, roof: 0 });
  const e = explodeOffsets(1, 2.6); assert.ok(e.roof > 2 && e.slab < 0);
  assert.ok(explodeOffsets(0.5).roof < e.roof);
  const p = tiltParallax(45, 0, { beta: 45, gamma: 0 }); assert.equal(p.rot, 0); assert.equal(p.tilt, 0);
  assert.equal(tiltParallax(45, 90).rot, 0.6, "begrænset");
  const tags = roomTags(demoHouse()); assert.ok(tags.length >= 2 && tags.every((t) => /m²$/.test(t.text)));
});

test("hologram: hele vejen rundt, vægge skilles ad udad", async () => {
  const { camPos, wallOutward, nearestWall, VIEWS, LAYERS, openingFrames } = await import("../holo-cad.js");
  const under = camPos(0, -1.05, 10, 1); assert.ok(under[1] < 0, "kameraet kan komme under huset");
  const top = camPos(0, 1.5, 10, 1); assert.ok(top[1] > 10 && Math.hypot(top[0], top[2]) < 1);
  const W = (a, b, type = "ext", openings = []) => ({ x1: a[0], y1: a[1], x2: b[0], y2: b[1], type, thickness: 300, openings });
  const m = { wallHeight: 2600, walls: [W([0, 0], [8000, 0], "ext", [{ pos: 2000, width: 1000, height: 1200, sill: 900 }]), W([8000, 0], [8000, 6000]), W([8000, 6000], [0, 6000]), W([0, 6000], [0, 0]), W([4000, 0], [4000, 6000], "int")] };
  const o = wallOutward(m);
  assert.ok(o[0].y < 0 && o[2].y > 0 && o[1].x > 0 && o[3].x < 0, JSON.stringify(o)); assert.ok(Math.abs(o[4].x) + Math.abs(o[4].y) <= 1); assert.equal(o[4].k, 0.5);
  assert.equal(nearestWall(m, 7900, 3000), 1); assert.equal(nearestWall(m, 4050, 3000), 4);
  assert.equal(openingFrames(m)[0].wi, 0);
  assert.ok(VIEWS.under[2] < 0 && LAYERS.length >= 10);
});
