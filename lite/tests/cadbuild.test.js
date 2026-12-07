import { test } from "node:test";
import assert from "node:assert/strict";
import { demoHouse, validateModel, toIFC } from "../cad.js";
import * as B from "../cad-build.js";
import * as E from "../cad-edit.js";

test("opbygning: tykkelse, U-værdi og BR18-krav", () => {
  const s = B.buildSummary(B.DEFAULT_BUILD);
  const ext = s.find((x) => x.part === "ext"), roof = s.find((x) => x.part === "roof");
  assert.equal(ext.tykkelse, 398);
  assert.ok(ext.U > 0.14 && ext.U < 0.17, `hulmur U ${ext.U}`);   // 190 mm mineraluld λ34 ≈ 0,16
  assert.equal(ext.krav, 0.30); assert.equal(ext.ok, true);
  assert.ok(roof.U < 0.15, "koldt loft regnes kun på loftslagene");
  const thin = B.uOf({ ins: { ext: 50 } }, "ext");
  assert.ok(thin.U > 0.3 && thin.ok === false, "50 mm isolering opfylder ikke kravet");
  assert.ok(B.uOf({ ins: { roof: 450 } }, "roof").U < roof.U, "mere isolering giver lavere U");
});

test("applyBuild sætter vægtykkelser og bevarer geometrien", () => {
  const m = B.applyBuild(demoHouse(), { ext: "traeskelet" });
  assert.equal(m.walls.find((w) => w.type === "ext").thickness, B.thicknessOf(B.layersOf(m.build, "ext")));
  assert.equal(m.walls.find((w) => w.type === "int").thickness, 96);
  assert.equal(m.walls[0].x2, demoHouse().walls[0].x2);
  assert.ok(validateModel(m).ok);
  assert.ok(toIFC(m).includes("IFCWALL"));
});

test("lag i planen springer åbninger over og har isoleringssignatur", () => {
  const m = B.applyBuild(demoHouse(), {});
  const L = B.planLayers(m);
  assert.ok(L.lines.length > 8 && L.zig.length > 4 && L.hatch.length > 20);
  // Ingen laglinje må krydse midten af et vindue i sydfacaden (væg 0, åbning ved 2000)
  const crosses = L.lines.some(([a, b]) => Math.abs(a[1]) < 400 && Math.min(a[0], b[0]) < 1900 && Math.max(a[0], b[0]) > 2100);
  assert.equal(crosses, false);
  assert.equal(B.planLayers({ walls: demoHouse().walls }).lines.length, 0, "uden opbygning tegnes ingen lag");
});

test("detaljesnit tegnes for alle tagtyper med isolering og U-værdier", () => {
  for (const [roof, rb] of [[{ type: "gable", pitch: 30 }, "koldtloft"], [{ type: "hip", pitch: 25 }, "varmtag"], [{ type: "flat" }, "fladt"], [{ type: "mono", pitch: 15 }, "varmtag"]]) {
    const m = B.applyBuild({ ...demoHouse(), roof }, { roof: rb });
    const svg = B.detailSectionSVG(m);
    assert.ok(svg.startsWith("<svg") && svg.endsWith("</svg>"), roof.type);
    assert.ok(!/NaN|undefined/.test(svg), `${roof.type}: ugyldige tal`);
    assert.ok(svg.includes("U = ") && svg.includes("Mineraluld"), roof.type);
  }
});

test("stræk: flyt væg og endepunkt holder planen sammen og retvinklet", () => {
  const m = demoHouse();
  const n = E.moveWall(m, 1, 1000, 0);                 // østvæggen 1 m ud
  assert.equal(n.walls[0].x2, 11000); assert.equal(n.walls[2].x1, 11000);
  const k = E.moveEndpoint(m, 0, 2, [12000, 300]);      // stræk sydvæggen → østvæggen følger med
  assert.equal(k.walls[1].x1, 12000); assert.equal(k.walls[1].x2, 12000); assert.equal(k.walls[2].x1, 12000);
  assert.ok(validateModel(k).ok);
  assert.throws(() => E.moveOpening(m, 0, 0, 5000), /overlappe/);
  assert.equal(E.moveOpening(m, 0, 0, 3000).walls[0].openings[0].pos, 3000);
  assert.equal(E.addRect({ walls: [] }, [0, 0], [4000, 3000]).walls.length, 4);
});

test("kommandolinje som i AutoCAD", () => {
  assert.deepEqual(E.parseCommand("4500", { start: [0, 0], dir: [1, 0] }).p, [4500, 0]);
  assert.deepEqual(E.parseCommand("4,5", { start: [0, 0], dir: [0, -1] }).p, [0, -4500]);
  assert.deepEqual(E.parseCommand("@3000,1000", { start: [100, 100] }).p, [3100, 1100]);
  assert.deepEqual(E.parseCommand("@2000<90", { start: [0, 0] }).p, [0, 2000]);
  assert.equal(E.parseCommand("r").tool, "rect");
  assert.equal(E.parseCommand("VÆG").tool, "ext");
  assert.equal(E.parseCommand("c").kind, "close");
  assert.equal(E.parseCommand("f -300").d, -300);
  assert.equal(E.parseCommand("hvad").kind, "error");
  assert.equal(E.snap([9990, 30], demoHouse(), { tol: 250 }).kind, "endpoint");
  assert.equal(E.snap([5000, 40], demoHouse(), { tol: 300, grid: 0, mid: true }).kind, "midpoint");
  assert.equal(E.snap([6600, 8040], demoHouse(), { tol: 300, grid: 0, mid: false, near: true }).kind, "nearest");
  assert.deepEqual(E.parseCommand("2500,4000", { start: [0, 0] }).p, [2500, 4000]);
});

import { heatLoss, applyBuild as aB } from "../cad-build.js";
test("varmetab: mere isolering giver mindre varmetab", () => {
  const m1 = aB(demoHouse(), { ins: { ext: 100, roof: 150 } }), m2 = aB(demoHouse(), { ins: { ext: 240, roof: 400 } });
  const a = heatLoss(m1), b = heatLoss(m2);
  assert.ok(a.H > b.H && a.kwh > b.kwh, `${a.H} > ${b.H}`);
  assert.ok(Math.abs(a.parts.reduce((s, p) => s + p.andel, 0) - 1) < 1e-9);
  assert.ok(b.kwh > 1000 && b.kwh < 20000, String(b.kwh));
});
