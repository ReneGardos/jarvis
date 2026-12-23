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

test("3D: hjul, vinger og ben lever, går op i filmens længde, og kun hos de ting, det passer til", async () => {
  const { partLife, partTurn, easier } = await import("../sketch-3d.js");
  assert.equal(partLife("bil2", "kør", "fælg12").how, "hjul"); assert.equal(partLife("hund", "gå", "ben1").how, "ben"); assert.equal(partLife("fugl", "flyv", "vinge").how, "vinge"); assert.equal(partLife("sommerfugl", "svæv", "prik2").how, "fold");
  for (const [n, a, id] of [["bil", "hop", "fælg1"], ["stol", "gå", "ben1"], ["fly", "flyv", "vinge"], ["bil", "kør", "krop"]]) assert.equal(partLife(n, a, id), null);
  for (const how of ["hjul", "ben", "vinge", "fold"]) for (const laps of [1, 2]) partTurn(how, 0, laps).forEach((v, i) => { const e = partTurn(how, 1, laps)[i]; assert.ok(Math.abs(Math.sin(v) - Math.sin(e)) < 1e-6 && Math.abs(Math.cos(v) - Math.cos(e)) < 1e-6, how); });
  assert.ok(partTurn("hjul", 0.01)[2] < 0, "ruller fremad (mod højre)");
  assert.equal(easier(60, 0), 1); assert.equal(easier(60, 1), 2); assert.equal(easier(60, 2), 2); assert.equal(easier(16, 1), 1);
});

test("gem: som film eller billede", () => {
  for (const [t, as] of [["gem", ""], ["Gem den.", ""], ["gem den som video", "video"], ["gem filmen", "video"], ["gem videoen", "video"], ["gem billedet", "image"], ["gem det som et billede", "image"], ["kan du gemme den som mp4", "video"]]) { const r = m.sketchIntent(t); assert.equal(r.mode, "save", t); assert.equal(r.as, as, t); }
  for (const t of ["lav en video", "gem huset bag træet"]) assert.notEqual(m.sketchIntent(t).mode, "save", t);
});
