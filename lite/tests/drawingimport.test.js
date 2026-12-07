import { test } from "node:test";
import assert from "node:assert/strict";
import { fitPlanToFootprint, mergePlan, alignSewer, sewerLengths } from "../drawing-import.js";
import { bounds } from "../cad.js";

const rect = (w, d, t = 400) => [[0, 0, w, 0], [w, 0, w, d], [w, d, 0, d], [0, d, 0, 0]].map(([x1, y1, x2, y2]) => ({ x1, y1, x2, y2, thickness: t, type: "ext", openings: [] }));

test("plantegning fra arkivet skaleres (og drejes) til husets rigtige mål", () => {
  const ref = { walls: rect(12000, 8000), roof: { type: "gable" }, build: { ext: "hulmur" }, site: { grund: 800 } };
  const plan = { walls: [...rect(4000, 6000), { x1: 2000, y1: 0, x2: 2000, y2: 6000, thickness: 100, type: "int", openings: [{ pos: 3000, width: 900, type: "door" }] }], labels: [{ x: 1000, y: 3000, text: "Stue" }] };
  const r = fitPlanToFootprint(plan, ref);
  assert.equal(r.rotated, true, "på højkant → drejet");
  const b = bounds({ walls: r.model.walls.filter((w) => w.type === "ext") });
  assert.equal(Math.round(b.w), 12000); assert.equal(Math.round(b.d), 8000);
  const m = mergePlan(ref, plan);
  assert.equal(m.roof.type, "gable"); assert.equal(m.site.grund, 800); assert.equal(m.walls.length, 5); assert.ok(m.labels.some((l) => l.text === "Stue"));
});

test("kloaktegning: pixels → mm på huset, længder pr. type", () => {
  const m = { walls: rect(10000, 8000) };
  const ai = { hus_px: [[100, 100], [600, 100], [600, 500], [100, 500]],
    ledninger: [{ type: "spildevand", punkter: [[600, 300], [800, 300]], dim_mm: 110 }, { type: "regnvand", punkter: [[100, 100], [100, 50]] }, { type: "x", punkter: [[1, 1]] }],
    broende: [{ type: "rensebroend", x: 800, y: 300 }], stik: { x: 900, y: 300 } };
  const k = alignSewer(ai, m);
  assert.equal(k.ledninger.length, 2); assert.equal(k.rotated, false);
  const [p0, p1] = k.ledninger[0].pts;
  assert.equal(p0[0], 10200, "husets østfacade (ydermål)"); assert.ok(p1[0] > p0[0] && p0[1] === p1[1]);
  assert.equal(k.broende[0].type, "rensebroend"); assert.ok(k.stik.x > p1[0]);
  const L = sewerLengths(k); assert.ok(L.spildevand > 3 && L.spildevand < 5 && L.regnvand > 0);
  assert.throws(() => alignSewer({ hus_px: [] }, m), /huset/);
});
