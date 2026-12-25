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

// ---- Etagedæk, trappehul og inventar ovenpå ----
import { deckPlates, stairHoles, upperItems, stairRise, itemsOn } from "../levels.js";
import { demoHouse as demo2 } from "../cad.js";
import { applyOps as ops2 } from "../cad-ops.js";
import { siteParts as parts2 } from "../site-elements.js";

test("etagedæk: ét dæk pr. etageskel, med hul hvor trappen kommer op", () => {
  const m = { ...demo2(), floors: 2, items: [{ id: "t", type: "trappe", x: 2000, y: 6500, w: 900, d: 3000, rot: 0 }] };
  assert.deepEqual(deckPlates(demo2()), []);                       // ét plan: intet dæk
  const [d] = deckPlates(m);
  assert.equal(d.k, 1); assert.equal(d.z0, 2600); assert.equal(d.z1, 2900);
  assert.deepEqual(d.holes, [{ x0: 1500, y0: 4950, x1: 2500, y1: 8050 }]);
  // Pladerne dækker hele huset undtagen hullet (hullet rager 50 mm ud over husets kant mod nord, så kun 3,05 m × 1 m skæres væk)
  const areal = d.rects.reduce((a, r) => a + (r.x1 - r.x0) * (r.y1 - r.y0), 0);
  assert.equal(areal, 10000 * 8000 - 1000 * 3050);
  for (const r of d.rects) assert.ok(!(r.x0 < 2500 && r.x1 > 1500 && r.y0 < 8000 && r.y1 > 4950), "ingen plade ligger hen over trappehullet");
  // Uden trappe: én hel plade
  assert.equal(deckPlates({ ...demo2(), floors: 2 })[0].rects.length, 1);
  // Tre etager: to dæk; hullet i det øverste følger trappen på 1. sal
  const tre = deckPlates({ ...m, floors: 3, levels: { 1: { items: [{ type: "trappe", x: 7000, y: 2000, w: 900, d: 3000, rot: 90 }] } } });
  assert.deepEqual(tre.map((x) => [x.k, x.z0]), [[1, 2600], [2, 5500]]);
  assert.deepEqual(tre[1].holes, [{ x0: 5450, y0: 1500, x1: 8550, y1: 2500 }]);   // drejet 90°: 3 m på langs af x
  assert.deepEqual(stairHoles(m, 1).length, 1); assert.deepEqual(stairHoles(m, 2), []);
});

test("etager: inventar ovenpå står på sit eget gulv, og trappen når op til næste etage", () => {
  const m = { ...demo2(), floors: 3, items: [{ type: "sofa", x: 1, y: 1 }], levels: { 1: { items: [{ type: "seng2", x: 3000, y: 3000 }] }, 2: { items: [{ type: "reol", x: 1000, y: 1000 }, { type: "skrivebord", x: 2000, y: 1000 }] } } };
  const up = upperItems(m);
  assert.deepEqual(up.map((t) => [t.type, t.floor, t.z]), [["seng2", 1, 2900], ["reol", 2, 5800], ["skrivebord", 2, 5800]]);
  assert.deepEqual(upperItems({ ...m, floors: 1 }), []);           // etagerne er slået fra: intet ovenpå
  assert.equal(itemsOn(m, 0).length, 1); assert.equal(itemsOn(m, 2).length, 2); assert.deepEqual(itemsOn(m, 5), []);
  assert.equal(stairRise(m, 0), 2900); assert.equal(stairRise(m, 2), 2600); assert.equal(stairRise(demo2(), 0), 2600);
});

test("ret med ord: terrasse og indkørsel lægges på grunden og kan fjernes igen", () => {
  const m = { ...demo2(), site: { grundPts: [[-8000, -9000], [18000, -9000], [18000, 16000], [-8000, 16000]] } };
  const r = ops2(m, [{ op: "terrasse", side: "syd", bredde: 6000, dybde: 4000, rum: "Stue" }, { op: "indkørsel", side: "øst" }]);
  assert.deepEqual(r.fejl, []); assert.equal(r.gjort.length, 2);
  const [t, i] = parts2(r.m);
  assert.equal(t.type, "terrasse"); assert.equal(t.y1, -150); assert.equal(t.y0, -4150); assert.equal(t.x1 - t.x0, 6000); assert.ok(t.x0 >= -150 && t.x1 <= 10150, "ud for rummet og inden for husets hjørner");
  assert.equal(i.type, "indkoersel"); assert.equal(i.x0, 10150); assert.equal(i.x1, 18000);   // fra østfacaden ud til skel
  const f = ops2(r.m, [{ op: "fjern_terrasse" }]); assert.equal(parts2(f.m).length, 1);
  assert.match(ops2(f.m, [{ op: "fjern_terrasse" }]).fejl[0], /ingen terrasse/);
  assert.match(ops2(m, [{ op: "terrasse", rum: "Garage" }]).fejl[0], /kan ikke finde rummet/);
});
