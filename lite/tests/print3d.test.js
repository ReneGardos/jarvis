import { test } from "node:test";
import assert from "node:assert/strict";
import * as G from "../print3d-geo.js";
import { mesh3d, demoHouse } from "../cad.js";

test("boks og cylinder: volumen og vandtæt", () => {
  const b = G.box(10, 20, 30);
  assert.ok(Math.abs(G.volume(b) - 6000) < 1e-6); assert.equal(G.openEdges(b), 0);
  const c = G.cylinder(10, 10, { seg: 96 });
  assert.ok(Math.abs(G.volume(c) - Math.PI * 1000) / (Math.PI * 1000) < 0.01); assert.equal(G.openEdges(c), 0);
  const tube = G.cylinder(10, 5, { hole: 5, seg: 96 });
  assert.ok(Math.abs(G.volume(tube) - Math.PI * 75 * 5) / (Math.PI * 375) < 0.01); assert.equal(G.openEdges(tube), 0);
  const sp = G.sphere(10, { seg: 48 }); assert.ok(Math.abs(G.volume(sp) - (4 / 3) * Math.PI * 1000) / 4188 < 0.03); assert.equal(G.openEdges(sp), 0);
});

test("højdekort: relief og lithophane er lukkede og har rigtig størrelse", () => {
  const w = 20, h = 10, g = new Float32Array(w * h).map((_, i) => (i % w) / (w - 1));
  const r = G.heightmapSolid(g, w, h, { widthMm: 50, base: 1, depth: 2 });
  assert.equal(G.openEdges(r), 0);
  const bb = G.bbox(r); assert.ok(Math.abs(bb.size[0] - 50) < 1e-6 && Math.abs(bb.size[2] - 3) < 0.01);
  const L = G.heightmapSolid(g, w, h, { widthMm: 50, base: 0.8, depth: 2.4, lithophane: true });
  assert.equal(G.openEdges(L), 0); assert.ok(G.volume(L) > 50 * 22 * 0.8);
});

test("silhuet: største figur ekstruderes vandtæt", () => {
  const w = 12, h = 12, g = new Float32Array(w * h).fill(1);
  for (let y = 2; y < 9; y++) for (let x = 2; x < 9; x++) g[y * w + x] = 0;
  g[11 * w + 11] = 0;                                                         // støjprik
  const mask = G.largestBlob(G.maskFrom(g, w, h, 0.5), w, h);
  assert.equal(mask.reduce((a, b) => a + b, 0), 49);
  const m = G.extrudeMask(mask, w, h, { widthMm: 12, height: 3 });
  assert.equal(G.openEdges(m), 0); assert.ok(Math.abs(G.volume(m) - 49 * 3) < 1e-6);
});

test("primitiver, skabeloner, husmodel og binær STL", () => {
  const m = G.fromPrimitives([{ type: "box", size: [20, 10, 5] }, { type: "cylinder", r: 3, h: 8, at: [0, 0, 5] }, { type: "nonsens" }]);
  assert.ok(G.triCount(m) > 12);
  for (const k of Object.keys(G.TEMPLATES)) { const t = G.template(k, {}); assert.ok(G.triCount(t) > 10, k); assert.ok(G.volume(t) > 0, k); }
  assert.equal(G.openEdges(G.template("afstand")), 0);
  const hp = G.holePlate(40, 20, 4, 24, 10, 2.25); assert.ok(Math.abs(G.volume(hp) - (40 * 20 - Math.PI * 2.25 ** 2) * 4) < 3);
  const house = G.placeOnBed(G.houseMesh(mesh3d(demoHouse()), { scale: 100 }));
  const bb = G.bbox(house); assert.ok(Math.abs(bb.min[2]) < 1e-9 && bb.size[0] > 50 && bb.size[0] < 200, JSON.stringify(bb.size));
  const stl = G.toBinarySTL(G.box(1, 1, 1));
  assert.equal(stl.byteLength, 84 + 12 * 50); assert.equal(new DataView(stl).getUint32(80, true), 12);
  const st = G.printStats(G.box(20, 20, 20)); assert.equal(st.cm3, 8); assert.ok(st.gram > 3 && st.gram < 10);
});
