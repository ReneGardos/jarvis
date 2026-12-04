// Strukturvalidering af DXF-eksporterne (R12/AC1009-kompatibel ASCII-DXF).
import { test } from "node:test";
import assert from "node:assert/strict";
import { toDXF, toDXF3D, facadeDXF, sectionDXF, demoHouse } from "../cad.js";
import { validateDXF } from "./dxfcheck.js";

for (const [name, make] of [
  ["2D-plan", () => toDXF(demoHouse())],
  ["3D", () => toDXF3D(demoHouse())],
  ["facade syd", () => facadeDXF(demoHouse(), "south")],
  ["snit", () => sectionDXF(demoHouse(), "x")],
]) {
  test(`DXF ${name}: velformet (par, sektioner, tal, lag, ASCII, EOF)`, () => {
    const v = validateDXF(make());
    assert.deepEqual(v.errors.slice(0, 8), []);
  });
}

test("DXF: danske rumnavne kodes som \\U+XXXX og tegnsættet er angivet", () => {
  const m = demoHouse(); m.labels = [{ x: 2000, y: 2500, text: "Køkken/alrum" }, { x: 7000, y: 2500, text: "Værelse" }];
  const d = toDXF(m);
  assert.deepEqual(validateDXF(d).errors, []);
  assert.match(d, /K\\U\+00F8kken\/alrum/);
  assert.match(d, /\$DWGCODEPAGE\n3\nANSI_1252/);
});

test("DXF: dørslag skrives som R12-POLYLINE med lige mange VERTEX og en SEQEND", () => {
  const d = toDXF(demoHouse());
  const polys = (d.match(/\nPOLYLINE\n/g) || []).length, seqs = (d.match(/\nSEQEND\n/g) || []).length;
  assert.ok(polys > 0);
  assert.equal(polys, seqs);
  assert.doesNotMatch(d, /LWPOLYLINE/);
});
