import { test } from "node:test";
import assert from "node:assert/strict";
import * as m from "../sketch.js";
import { quickDraw } from "../sketch-lib.js";
import { GROUND } from "../sketch-back.js";
import { groundLine, moveBody } from "../sketch-3d.js";

const f = { x: 300, y: 400, w: 200, h: 100, rot: 0, flip: false };
const near = (a, b, e = 0.02) => assert.ok(Math.abs(a - b) < e, `${a} ≈ ${b}`);

test("3D: rundtur, der kigger den vej, den kører, og ender, hvor den begyndte", () => {
  for (const act of ["kør", "gå", "flyv", "svøm", "sejl"]) for (const name of ["bil", "hund"]) for (const dir of [0, 1, -1]) {
    const a = { act, dir }, at = (k) => moveBody(f, a, k, name), s = at(0), e = at(0.99999);
    near(s.dx, 0); near(s.dy, 0); near(s.dz, 0); near(e.dx, 0, 0.5); near(e.dz, 0, 0.5);
    const p = at(0.2), q = at(0.2001), nose = (name === "hund" ? -1 : 1) * Math.sign(p.sx);   // næsens retning efter drej = fartretningen
    const v = [q.dx - p.dx, q.dz - p.dz], l = Math.hypot(...v), head = [nose * Math.cos(p.yaw), -nose * Math.sin(p.yaw)];
    assert.ok((v[0] * head[0] + v[1] * head[1]) / l > 0.99, `${name} ${act} ${dir}: kigger fremad`);
    if (dir) assert.equal(Math.sign(at(0.01).dx), dir);
  }
  assert.ok(moveBody(f, { act: "let" }, 0.9, "raket").dy > 300); assert.ok(moveBody(f, { act: "hop" }, 0.08, "kat").dy > 10); assert.ok(moveBody(f, { act: "op" }, 0, "sol").dz < 0);
});

test("3D: jorden ligger under det, der står længst nede, og delene kender deres ting", () => {
  let sc = m.applyOps(m.emptyScene(), quickDraw("tegn en bil", m.emptyScene()).ops).scene;
  assert.equal(groundLine(m.view(sc)), null);
  sc = m.applyOps(sc, { back: "dag" }).scene; const y = groundLine(m.view(sc)), b = m.objectBounds(sc, "bil"); near(y, b.y1, 0.5); assert.ok(y >= GROUND);
  assert.equal(groundLine(m.view(m.applyOps(sc, { back: "rum" }).scene)), null);
  const t = m.to3d(m.view(sc)); assert.ok(t.parts.every((p) => p.group === "bil") && Number.isFinite(t.cx));
});
