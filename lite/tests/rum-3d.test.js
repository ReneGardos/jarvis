import test from "node:test";
import assert from "node:assert/strict";
import { harSpots, hjoerneUd, spotPladser } from "../rum-3d.js";
import { mesh3d } from "../cad.js";

test("spots: jævnt fordelt, inde i rummet og aldrig flere end grænsen", () => {
  const b = { x0: 100, y0: 200, x1: 5100, y1: 3200 }, P = spotPladser(b); assert.equal(P.length, 6); for (const [x, y] of P) assert.ok(x > b.x0 + 400 && x < b.x1 - 400 && y > b.y0 + 400 && y < b.y1 - 400);
  assert.ok(spotPladser({ x0: 0, y0: 0, x1: 12000, y1: 9000 }).length <= 12); assert.deepEqual(spotPladser({ x0: 0, y0: 0, x1: 500, y1: 3000 }), []);
  assert.ok(harSpots("vaad") && harSpots("bo", "Køkken-alrum") && !harSpots("bo", "Stue"));
});
test("vægkronen fylder hjørnet ud, men ikke hvor en væg støder midt på en anden", () => {
  const W = [{ x1: 0, y1: 0, x2: 8000, y2: 0, thickness: 400 }, { x1: 8000, y1: 0, x2: 8000, y2: 6000, thickness: 400 }, { x1: 4000, y1: 0, x2: 4000, y2: 6000, thickness: 100 }];
  assert.deepEqual(hjoerneUd(W, W[0]), [0, 200]); assert.deepEqual(hjoerneUd(W, W[1]), [200, 0]); assert.deepEqual(hjoerneUd(W, W[2]), [0, 0]);
});
test("to gavle på samme linje: gavlens skrå kant er aldrig en tagfod (ingen tagrende op ad gavlen)", () => {
  for (const P of [[[0, 0], [5800, 0], [5791, 953], [9047, 1698], [9200, 0], [14200, 0], [14405, 8110], [9626, 7969], [9965, 8969], [-69, 9245]], [[0, 0], [4100, 0], [4505, 270], [7013, 488], [7200, 0], [12300, 0], [12730, 9488], [8031, 9451], [8437, 11666], [-437, 12072]]]) {
    const me = mesh3d({ wallHeight: 2600, build: {}, roof: { type: "gable", pitch: 25, overhang: 400 }, walls: P.map((p, i) => { const q = P[(i + 1) % P.length]; return { x1: p[0], y1: p[1], x2: q[0], y2: q[1], thickness: 380, type: "ext", openings: [] }; }) });
    assert.ok(me.marks.eave.length > 3 && me.marks.rake.length >= 4); for (const e of me.marks.eave) { assert.ok(Math.abs(e.a[2] - e.b[2]) < 20, "skrå tagfod"); assert.ok(Math.hypot(...e.out) > 0.9); }
  }
});
