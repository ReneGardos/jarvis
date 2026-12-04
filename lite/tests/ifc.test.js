// IFC4-eksporten valideret mod skemaregler med tests/step.js.
import { test } from "node:test";
import assert from "node:assert/strict";
import { toIFC, demoHouse } from "../cad.js";
import { validateIFC4, decodeStepString } from "./step.js";

const types = (ents, t) => [...ents.values()].filter((e) => e.type === t);

test("IFC4: demohuset er gyldigt efter skemaregler (attributter, referencer, ASCII, REAL, 2D/3D, GUID)", () => {
  const v = validateIFC4(toIFC(demoHouse(), { name: "Testhus" }));
  assert.deepEqual(v.errors.slice(0, 10), []);
  assert.ok(v.ok);
});

test("IFC4: vinduer og døre eksporteres som åbning + IfcWindow/IfcDoor med void- og fill-relationer", () => {
  const m = demoHouse();
  const nWin = m.walls.flatMap((w) => w.openings || []).filter((o) => o.type === "window").length;
  const nDoor = m.walls.flatMap((w) => w.openings || []).filter((o) => o.type === "door").length;
  const { ents } = validateIFC4(toIFC(m));
  assert.equal(types(ents, "IFCWINDOW").length, nWin);
  assert.equal(types(ents, "IFCDOOR").length, nDoor);
  assert.equal(types(ents, "IFCOPENINGELEMENT").length, nWin + nDoor);
  assert.equal(types(ents, "IFCRELVOIDSELEMENT").length, nWin + nDoor);
  assert.equal(types(ents, "IFCRELFILLSELEMENT").length, nWin + nDoor);
  // hver void-relation peger fra en væg til en åbning; hver fill fra en åbning til et vindue/en dør
  const byId = (r) => ents.get(+r.replace("#", ""));
  for (const rv of types(ents, "IFCRELVOIDSELEMENT")) { assert.equal(byId(rv.args[4]).type, "IFCWALL"); assert.equal(byId(rv.args[5]).type, "IFCOPENINGELEMENT"); }
  for (const rf of types(ents, "IFCRELFILLSELEMENT")) { assert.equal(byId(rf.args[4]).type, "IFCOPENINGELEMENT"); assert.match(byId(rf.args[5]).type, /IFCWINDOW|IFCDOOR/); }
  // vinduer/døre er placeret i etagen; åbninger er ikke (de er huller i væggen)
  const contained = types(ents, "IFCRELCONTAINEDINSPATIALSTRUCTURE").flatMap((r) => r.args[4].slice(1, -1).split(",").map((x) => byId(x).type));
  assert.equal(contained.filter((t) => t === "IFCWINDOW").length, nWin);
  assert.ok(!contained.includes("IFCOPENINGELEMENT"));
});

test("IFC4: mål og navne er korrekte (meter, danske tegn bevaret via \\X2\\-kodning)", () => {
  const { ents } = validateIFC4(toIFC(demoHouse(), { name: "Hus på Ærø" }));
  assert.equal(decodeStepString(types(ents, "IFCPROJECT")[0].args[2]), "Hus på Ærø");
  assert.equal(decodeStepString(types(ents, "IFCWALL")[0].args[2]), "Ydervæg");
  // første vindue i demohuset: 1200 × 1300 mm
  const w = types(ents, "IFCWINDOW")[0];
  assert.equal(parseFloat(w.args[8]), 1.3);
  assert.equal(parseFloat(w.args[9]), 1.2);
  // væghøjde 2600 mm → ekstrudering 2.6 m
  assert.ok(types(ents, "IFCEXTRUDEDAREASOLID").some((s) => parseFloat(s.args[3]) === 2.6));
});

test("IFC4: GlobalId'er er forskellige mellem to eksporter", () => {
  const a = validateIFC4(toIFC(demoHouse())), b = validateIFC4(toIFC(demoHouse()));
  const ga = types(a.ents, "IFCWALL")[0].args[0], gb = types(b.ents, "IFCWALL")[0].args[0];
  assert.notEqual(ga, gb);
});

test("IFC4: model uden åbninger og uden dæk er også gyldig", () => {
  const m = { wallHeight: 2400, slab: false, walls: [{ x1: 0, y1: 0, x2: 3000, y2: 0, thickness: 300, type: "ext" }, { x1: 3000, y1: 0, x2: 3000, y2: 2000, type: "int" }] };
  const v = validateIFC4(toIFC(m));
  assert.deepEqual(v.errors, []);
  assert.equal(types(v.ents, "IFCSLAB").length, 0);
});

// Uafhængigt geometrisk tjek: følg IfcLocalPlacement-kæden og regn verdenskoordinater ud.
import { along } from "../cad.js";
function worldOrigin(ents, placementRef) {
  const get = (r) => ents.get(+String(r).replace("#", ""));
  const vec = (r) => get(r).args[0].slice(1, -1).split(",").map(parseFloat);
  const chain = [];
  for (let p = get(placementRef); p; p = p.args[0] === "$" ? null : get(p.args[0])) chain.unshift(get(p.args[1]));
  // Komponér fra roden: hver akse har origo (loc), Z (axis) og X (refdir); Y = Z × X
  let O = [0, 0, 0], X = [1, 0, 0], Y = [0, 1, 0], Z = [0, 0, 1];
  for (const ax of chain) {
    const [lx, ly, lz] = vec(ax.args[0]);
    const z = ax.args[1] === "$" ? [0, 0, 1] : vec(ax.args[1]), x = ax.args[2] === "$" ? [1, 0, 0] : vec(ax.args[2]);
    const y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
    const toW = (v) => [0, 1, 2].map((i) => X[i] * v[0] + Y[i] * v[1] + Z[i] * v[2]);
    O = O.map((o, i) => o + toW([lx, ly, lz])[i]);
    [X, Y, Z] = [toW(x), toW(y), toW(z)];
  }
  return O;
}

test("IFC4: hvert vindue og hver dør ligger præcis hvor modellen siger (placeringskæden regnet til verdenskoordinater)", () => {
  const m = demoHouse();
  const { ents } = validateIFC4(toIFC(m));
  const fills = [...ents.values()].filter((e) => e.type === "IFCWINDOW" || e.type === "IFCDOOR");
  const expected = m.walls.flatMap((w) => (w.openings || []).map((o) => { const [x, y] = along(w, o.pos); return [x / 1000, y / 1000, (o.sill || 0) / 1000]; }));
  assert.equal(fills.length, expected.length);
  fills.forEach((f, i) => {
    const got = worldOrigin(ents, f.args[5]);
    got.forEach((v, k) => assert.ok(Math.abs(v - expected[i][k]) < 1e-6, `åbning ${i}: ${got.map((x) => x.toFixed(3))} ≠ ${expected[i]}`));
  });
});
