// STEP AP214-eksport. Kør: node --test tests/step.test.js
import { test } from "node:test";
import assert from "node:assert/strict";
import { demoHouse, faceNormal, mesh3d, plateSolids, stepSolids, toSTEP, wallBoxes } from "../cad.js";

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
  for (const k of ["SHAPE_DEFINITION_REPRESENTATION", "PRODUCT_DEFINITION_SHAPE", "SHAPE_REPRESENTATION_RELATIONSHIP",
    "FACETED_BREP_SHAPE_REPRESENTATION", "CLOSED_SHELL", "APPLICATION_PROTOCOL_DEFINITION"]) assert.ok(kinds.includes(k), k);
  assert.match(s, /SI_UNIT\(\.MILLI\.,\.METRE\.\)/);
  assert.ok(![...ents.values()].some((b) => /\d,|\(\d+\)|\d\)/.test(b.replace(/#\d+/g, "#").replace(/'[^']*'/g, "''").replace(/\d+\.\d*(E-?\d+)?/g, "R").replace(/\b(3|2000)\b/g, "N"))), "alle tal er REAL med punktum");
});

test("hver flade er plan, har en enhedsnormal og alle 3D-modellens flader er med", () => {
  const m = demoHouse(), { vertices: V, faces: F } = mesh3d(m);
  const ents = parse(toSTEP(m));
  const surf = [...ents.values()].filter((b) => b.startsWith("FACE_SURFACE"));
  // alt er legemer: én plan flade pr. side af hvert legeme (vægkasser, gulv- og tagplader)
  assert.equal(surf.length, stepSolids(m).reduce((a, so) => a + so.faces.length, 0));
  assert.ok(F.length > 0 && V.length > 0);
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

test("gulv og tag er plader med tykkelse for alle tagtyper – gulvet under z = 0, taget under tagfladen", () => {
  for (const type of ["gable", "hip", "mono", "flat"]) {
    const m = demoHouse(); m.roof = { type, pitch: 30, overhang: 500 };
    const pl = plateSolids(m), kinds = pl.map((p) => p.kind);
    assert.equal(kinds.filter((k) => k === "slab").length, 1, type);
    assert.ok(kinds.filter((k) => k === "roof").length >= 1, type);
    if (type === "mono") assert.equal(kinds.filter((k) => k === "gable").length, 2);
    const slab = pl.find((p) => p.kind === "slab");
    assert.equal(Math.min(...slab.pts.map((p) => p[2])), -100); assert.equal(Math.max(...slab.pts.map((p) => p[2])), 0);
    const roofTop = Math.max(...mesh3d(m).vertices.map((v) => v[2]));
    for (const r of pl.filter((p) => p.kind === "roof")) assert.ok(Math.max(...r.pts.map((p) => p[2])) <= roofTop + 0.01, "taget stikker ikke op over tagfladen");
    // gulvets rumfang = grundplan × 100 mm
    const b = mesh3d(m).bounds;
    assert.ok(Math.abs(slab.volume - b.w * b.d * 100) < 1, type);
    const ents = parse(toSTEP(m));
    assert.equal([...ents.values()].filter((x) => x.startsWith("FACETED_BREP(")).length, wallBoxes(m).length + pl.length, type);
  }
});

test("væggene er massive legemer: lukkede kasser med udadvendte sider og det rigtige rumfang", () => {
  const m = demoHouse(), boxes = wallBoxes(m);
  // rumfang = væggenes fulde rumfang minus hullerne til døre og vinduer
  const full = m.walls.reduce((a, w) => a + Math.hypot(w.x2 - w.x1, w.y2 - w.y1) * w.thickness * m.wallHeight, 0);
  const holes = m.walls.reduce((a, w) => a + (w.openings || []).reduce((b, o) => b + o.width * o.height * w.thickness, 0), 0);
  assert.ok(Math.abs(boxes.reduce((a, b) => a + b.volume, 0) - (full - holes)) < 1, "rumfang");
  const ents = parse(toSTEP(m));
  const kinds = [...ents.values()].map((b) => b.match(/^\(?([A-Z_0-9]+)/)[1]);
  assert.equal(kinds.filter((k) => k === "FACETED_BREP").length, stepSolids(m).length);
  assert.ok(!kinds.includes("OPEN_SHELL"), "ingen løse flader tilbage");
  assert.ok(kinds.includes("FACETED_BREP_SHAPE_REPRESENTATION") && kinds.includes("CLOSED_SHELL"));
  const nums = (b) => b.match(/\(([^()]*)\)\)$/)[1].split(",").map(Number);
  for (const [id, body] of ents) {
    if (!body.startsWith("CLOSED_SHELL")) continue;
    const faceIds = [...body.matchAll(/#(\d+)/g)].map((r) => +r[1]);
    assert.ok(faceIds.length >= 5, "et legeme har mindst 5 sider");
    const edges = new Map(), pts = [];
    const loops = faceIds.map((f) => {
      const bound = ents.get(+ents.get(f).match(/\(#(\d+)\)/)[1]);
      return [...ents.get(+bound.match(/#(\d+)/)[1]).matchAll(/#(\d+)/g)].map((r) => +r[1]);
    });
    for (const L of loops) for (let i = 0; i < L.length; i++) {
      const a = L[i], b = L[(i + 1) % L.length], k = a + ">" + b;
      assert.ok(!edges.has(k), `#${id}: samme kant to gange i samme retning (en side vender forkert)`);
      edges.set(k, true); pts.push(nums(ents.get(a)));
    }
    for (const k of edges.keys()) { const [a, b] = k.split(">"); assert.ok(edges.has(b + ">" + a), `#${id}: åben kant ${k}`); }
    // hver sides normal peger væk fra kassens midte
    const c = pts.reduce((s, p) => [s[0] + p[0] / pts.length, s[1] + p[1] / pts.length, s[2] + p[2] / pts.length], [0, 0, 0]);
    for (const L of loops) {
      const P = L.map((i) => nums(ents.get(i))), n = faceNormal(P), mid = P.reduce((s, p) => [s[0] + p[0] / P.length, s[1] + p[1] / P.length, s[2] + p[2] / P.length], [0, 0, 0]);
      assert.ok((mid[0] - c[0]) * n[0] + (mid[1] - c[1]) * n[1] + (mid[2] - c[2]) * n[2] > 0, `#${id}: siden vender indad`);
    }
  }
});
