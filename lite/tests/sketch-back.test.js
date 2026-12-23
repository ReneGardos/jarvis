import { test } from "node:test";
import assert from "node:assert/strict";
import * as m from "../sketch.js";
import { quickDraw } from "../sketch-lib.js";
import { BACKS, BACK_NAMES, GROUND, backColor, backFind, quickBack } from "../sketch-back.js";

const draw = (...ts) => ts.reduce((sc, t) => { const q = quickDraw(t, sc); return { ...m.applyOps(sc, q.ops).scene, last: q.name }; }, m.emptyScene());
const same = (a, b, msg) => a.forEach((s, i) => { for (const k of ["x", "y", "w", "h", "cx", "cy", "r", "rx", "ry", "size"]) if (s[k] != null) assert.ok(Math.abs(s[k] - b[i][k]) < 0.01, `${msg}: ${s.id}.${k} ${s[k]} ≠ ${b[i][k]}`);
  (s.points || []).forEach((p, j) => assert.ok(Math.hypot(p[0] - b[i].points[j][0], p[1] - b[i].points[j][1]) < 0.01, `${msg}: ${s.id} punkt ${j}`)); });

test("baggrunde: sig det, og kun hele sætninger", () => {
  for (const [t, k] of [["Sæt himmel og græs.", "dag"], ["gør det til nat", "nat"], ["skift baggrunden til en strand", "strand"], ["lav en solnedgang i baggrunden", "solnedgang"], ["baggrunden skal være sne", "sne"], ["sæt rummet som baggrund", "rum"]]) assert.equal(quickBack(t)?.ops.back, k, t);
  assert.deepEqual(quickBack("gør baggrunden blå").ops, { back: "", bg: "#1e88e5" });
  assert.equal(quickBack("fjern baggrunden").ops.back, "");
  for (const t of ["tegn en by med en park", "gør det større", "gør det rødt", "gør det til en raket", "tegn et hus", "lav det om til 3D", "læg den i baggrunden", "slet solen"]) assert.equal(quickBack(t), null, t);
  for (const k of BACK_NAMES) for (const w of BACKS[k].words) assert.equal(backFind(w), k, w);
});

test("baggrund gemmes i scenen, og en ren farve afløser den", () => {
  let sc = m.applyOps(draw("tegn et hus"), { back: "dag" }).scene;
  assert.equal(sc.back, "dag"); assert.equal(backColor(sc), "#cfeaff");
  assert.ok(sc.objects.hus.y + sc.objects.hus.h > GROUND, "huset står på græsset");
  sc = m.applyOps(sc, { transform: [{ name: "hus", dx: 10 }] }).scene; assert.equal(sc.back, "dag", "bevares ved andre ændringer");
  sc = m.applyOps(sc, { bg: "#ff0000" }).scene; assert.equal(sc.back, undefined); assert.equal(backColor(sc), "#ff0000");
  assert.match(m.sketchPrompt(sc, "x", { backs: BACK_NAMES })[0].content, /"back":"dag\|nat/);
});

test("del gruppen op: samme billede og samme ting – også efter flyt, større og drej", () => {
  const sc = draw("tegn et hus", "tegn et træ ved siden af huset", "tegn en sol");
  let g = m.applyOps(sc, m.quickGroup("gruppér huset og træet", sc).ops).scene; g.last = "gruppe";
  let q = m.quickSplit("Del gruppen op igen.", g), u = m.applyOps(g, q.ops).scene;
  assert.deepEqual(Object.keys(u.objects).sort(), ["hus", "sol", "træ"]); assert.deepEqual(u.sel, ["hus", "træ"]);
  same(m.resolve(sc), m.resolve(u), "uændret"); assert.ok(u.shapes.every((s) => !s.from));
  for (const t of [{ dx: -80, scale: 0.6 }, { rotate: 30 }, { flip: true }]) {
    const g2 = m.applyOps(g, { transform: [{ name: "gruppe", ...t }] }).scene;
    const u2 = m.applyOps(g2, m.quickSplit("del den op", g2).ops).scene;
    same(m.resolve(g2), m.resolve(u2), JSON.stringify(t));
  }
  // gruppe i gruppe deles ét trin ad gangen
  const gg = m.applyOps(g, { merge: { names: ["gruppe", "sol"], name: "alt" } }).scene;
  const one = m.applyOps(gg, { split: "alt" }).scene; assert.deepEqual(Object.keys(one.objects).sort(), ["gruppe", "sol"]);
  assert.deepEqual(Object.keys(m.applyOps(one, { split: "gruppe" }).scene.objects).sort(), ["hus", "sol", "træ"]);
  assert.equal(m.quickSplit("del huset op", sc), null); assert.equal(m.quickSplit("del gruppen op", sc), null);
});
