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
