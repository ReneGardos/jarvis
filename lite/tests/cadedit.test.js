import { test } from "node:test";
import assert from "node:assert/strict";
import { demoHouse, validateModel, toDXF, toIFC } from "../cad.js";
import { History, addLabel, addOpening, addWall, deleteWall, measure, nearestWall, ortho, removeLabel, removeOpening, snap, toGLTF, updateWall } from "../cad-edit.js";

const box = () => ({ wallHeight: 2600, walls: [
  { x1: 0, y1: 0, x2: 6000, y2: 0, thickness: 300, type: "ext", openings: [] },
  { x1: 6000, y1: 0, x2: 6000, y2: 4000, thickness: 300, type: "ext", openings: [] },
  { x1: 6000, y1: 4000, x2: 0, y2: 4000, thickness: 300, type: "ext", openings: [] },
  { x1: 0, y1: 4000, x2: 0, y2: 0, thickness: 300, type: "ext", openings: [] }], labels: [] });

test("snap: vægende vinder over gitter, ellers gitter", () => {
  assert.deepEqual(snap([5900, 120], box()), { x: 6000, y: 0, kind: "endpoint" });
  assert.deepEqual(snap([3040, 1960], box()), { x: 3000, y: 2000, kind: "grid" });
  assert.equal(snap([3043, 1960], box(), { grid: 0 }).kind, "free");
});

test("ortho låser til vandret/lodret", () => {
  assert.deepEqual(ortho([0, 0], [3000, 400]), [3000, 0]);
  assert.deepEqual(ortho([0, 0], [300, 4000]), [0, 4000]);
});

test("væg tilføjes uden at ændre den gamle model og afvises hvis for kort", () => {
  const m = box();
  const n = addWall(m, [3000, 0], [3050, 4000], "int");
  assert.equal(m.walls.length, 4);
  assert.deepEqual([n.walls[4].x1, n.walls[4].x2, n.walls[4].thickness], [3000, 3000, 108]);
  assert.ok(validateModel(n).ok);
  assert.throws(() => addWall(m, [0, 0], [50, 0]));
});

test("åbninger klemmes ind i væggen og må ikke overlappe", () => {
  let m = addOpening(box(), 0, 50, "door");
  assert.equal(m.walls[0].openings[0].pos, 600);            // 1000/2 + 100 fra hjørnet
  m = addOpening(m, 0, 3000, "window");
  assert.throws(() => addOpening(m, 0, 3300, "window"), /overlapper/);
  assert.throws(() => addOpening(box(), 0, 3000, "window", { height: 2000, sill: 900 }), /højere/);
  assert.ok(validateModel(m).ok);
  assert.equal(removeOpening(m, 0, 0).walls[0].openings.length, 1);
});

test("forkortet væg flytter åbninger ind eller fjerner dem (og siger det)", () => {
  const m = addOpening(addOpening(box(), 0, 5000, "window"), 0, 1000, "door");
  const n = updateWall(m, 0, { x2: 2000 });
  assert.ok(n.walls[0].openings.every((o) => o.pos + o.width / 2 <= 2000));
  const tiny = updateWall(m, 0, { x2: 900 });
  assert.equal(tiny._removed, 2);
  assert.throws(() => updateWall(m, 0, { x2: 20 }));
  assert.equal(updateWall(m, 0, { type: "int" }).walls[0].thickness, 108);
});

test("nærmeste væg og målebånd", () => {
  const hit = nearestWall(box(), [2500, 150]);
  assert.equal(hit.index, 0); assert.equal(hit.pos, 2500); assert.equal(hit.dist, 150);
  assert.equal(nearestWall(box(), [3000, 2000]), null);
  assert.deepEqual(measure([0, 0], [3000, 4000]), { dx: 3000, dy: 4000, length: 5000 });
});

test("rumtekster og sletning", () => {
  const m = addLabel(box(), [3000, 2000], "  Stue ");
  assert.equal(m.labels[0].text, "Stue");
  assert.throws(() => addLabel(box(), [0, 0], "  "));
  assert.equal(removeLabel(m, 0).labels.length, 0);
  assert.equal(deleteWall(m, 3).walls.length, 3);
});

test("fortryd/gentag", () => {
  const h = new History(box());
  const a = h.push(addWall(h.present, [0, 2000], [6000, 2000], "int"));
  h.push(addLabel(a, [1000, 1000], "Bad"));
  assert.equal(h.undo().labels.length, 0);
  assert.equal(h.undo().walls.length, 4);
  assert.equal(h.undo(), null);
  assert.equal(h.redo().walls.length, 5);
  h.push(deleteWall(h.present, 0));
  assert.equal(h.canRedo, false);                           // ny handling rydder gentag
  const lim = new History(1, 3); for (let i = 2; i < 10; i++) lim.push(i);
  assert.equal(lim.past.length, 3);
});

test("redigeret model kan stadig eksporteres til DXF og IFC", () => {
  let m = addWall(demoHouse(), [2000, 0], [2000, 3000], "int");
  m = addOpening(m, m.walls.length - 1, 1500, "door", { width: 800 });
  assert.match(toDXF(m), /EOF\s*$/);
  assert.match(toIFC(m), /IFCDOOR/);
});

test("glTF 2.0: gyldig struktur, buffer matcher, hjørner inden for min/max", () => {
  const g = JSON.parse(toGLTF(demoHouse()));
  assert.equal(g.asset.version, "2.0");
  const buf = Buffer.from(g.buffers[0].uri.split(",")[1], "base64");
  assert.equal(buf.length, g.buffers[0].byteLength);
  for (const bv of g.bufferViews) { assert.ok(bv.byteOffset + bv.byteLength <= buf.length); assert.equal(bv.byteOffset % 4, 0); }
  assert.ok(g.meshes[0].primitives.length >= 2);            // vægge + tag
  for (const p of g.meshes[0].primitives) {
    const acc = g.accessors[p.attributes.POSITION], bv = g.bufferViews[acc.bufferView];
    assert.equal(acc.count % 3, 0);
    const f = new Float32Array(buf.buffer.slice(buf.byteOffset + bv.byteOffset, buf.byteOffset + bv.byteOffset + bv.byteLength));
    for (let i = 0; i < f.length; i++) assert.ok(f[i] >= acc.min[i % 3] - 1e-6 && f[i] <= acc.max[i % 3] + 1e-6);
    const n = g.accessors[p.attributes.NORMAL];
    assert.equal(n.count, acc.count);
  }
});

test("BR18-viden har kontroldato og forældet viden opdages", async () => {
  const { SEED, SEED_CHECKED } = await import("../knowledge/br18.js");
  const { isStale } = await import("../core.js");
  assert.ok(SEED.length > 20 && SEED.every((k) => k.checked === SEED_CHECKED && k.source));
  assert.equal(isStale(SEED_CHECKED, new Date("2027-01-15")), false);
  assert.equal(isStale(SEED_CHECKED, new Date("2027-06-15")), true);
  assert.equal(isStale(undefined), false);
});
