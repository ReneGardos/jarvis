// STEP AP214-eksport. Kør: node --test tests/step.test.js
import { test } from "node:test";
import assert from "node:assert/strict";
import { demoHouse, faceNormal, mesh3d, toSTEP } from "../cad.js";

const parse = (s) => {
  const data = s.slice(s.indexOf("DATA;") + 5, s.lastIndexOf("ENDSEC;"));
  const ents = new Map();
  for (const line of data.split("\n").filter(Boolean)) {
    const m = line.match(/^#(\d+)=(.*);$/);
    assert.ok(m, "ugyldig linje: " + line);
    ents.set(+m[1], m[2]);
  }
  return ents;
};

test("filen er gyldig ISO 10303-21 med AP214-skema og produktstruktur", () => {
  const s = toSTEP(demoHouse(), { name: "Hus på Ågade" });
  assert.match(s, /^ISO-10303-21;\nHEADER;\n/);
  assert.match(s, /FILE_SCHEMA\(\('AUTOMOTIVE_DESIGN \{ 1 0 10303 214 1 1 1 1 \}'\)\);/);
  assert.ok(s.endsWith("ENDSEC;\nEND-ISO-10303-21;\n"));
  assert.ok(/^[\x20-\x7e\n]*$/.test(s), "kun ASCII");
  assert.match(s, /PRODUCT\('Hus p\\X2\\00E5\\X0\\ \\X2\\00C5\\X0\\gade'/);           // æøå kodet som \X2\
  const ents = parse(s);
  for (const [n, body] of ents) for (const r of body.matchAll(/#(\d+)/g)) assert.ok(ents.has(+r[1]), `#${n} peger på #${r[1]}, som ikke findes`);
  const kinds = [...ents.values()].map((b) => b.match(/^\(?([A-Z_]+)/)[1]);
  for (const k of ["SHAPE_DEFINITION_REPRESENTATION", "PRODUCT_DEFINITION_SHAPE", "MANIFOLD_SURFACE_SHAPE_REPRESENTATION",
    "SHELL_BASED_SURFACE_MODEL", "OPEN_SHELL", "APPLICATION_PROTOCOL_DEFINITION"]) assert.ok(kinds.includes(k), k);
  assert.match(s, /SI_UNIT\(\.MILLI\.,\.METRE\.\)/);
  assert.ok(![...ents.values()].some((b) => /\d,|\(\d+\)|\d\)/.test(b.replace(/#\d+/g, "#").replace(/'[^']*'/g, "''").replace(/\d+\.\d*(E-?\d+)?/g, "R").replace(/\b(3|2000)\b/g, "N"))), "alle tal er REAL med punktum");
});

test("hver flade er plan, har en enhedsnormal og alle 3D-modellens flader er med", () => {
  const m = demoHouse(), { vertices: V, faces: F } = mesh3d(m);
  const ents = parse(toSTEP(m));
  const surf = [...ents.values()].filter((b) => b.startsWith("FACE_SURFACE"));
  assert.equal(surf.length, F.filter((f) => faceNormal(f.v.map((i) => V[i]))).length);
  const nums = (b) => b.match(/\(([^()]*)\)\)$/)[1].split(",").map(Number);
  for (const b of surf) {
    const [, boundRef, planeRef] = b.match(/\(#(\d+)\),#(\d+)/);
    const loop = ents.get(+ents.get(+boundRef).match(/#(\d+)/)[1]);
    const pts = [...loop.matchAll(/#(\d+)/g)].map((r) => nums(ents.get(+r[1])));
    const [o, n] = [...ents.get(+ents.get(+planeRef).match(/#(\d+)/)[1]).matchAll(/#(\d+)/g)].slice(0, 2).map((r) => nums(ents.get(+r[1])));
    assert.ok(Math.abs(Math.hypot(...n) - 1) < 1e-5);
    for (const p of pts) assert.ok(Math.abs((p[0] - o[0]) * n[0] + (p[1] - o[1]) * n[1] + (p[2] - o[2]) * n[2]) < 0.01, "punkt uden for planet");
  }
});

test("udartede flader springes over, og normalen følger omløbsretningen", () => {
  assert.equal(faceNormal([[0, 0, 0], [1, 0, 0], [2, 0, 0]]), null);
  assert.deepEqual(faceNormal([[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]]), [0, 0, 1]);
  assert.deepEqual(faceNormal([[0, 1, 0], [1, 1, 0], [1, 0, 0], [0, 0, 0]]), [0, 0, -1]);
});
