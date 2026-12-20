import test from "node:test";
import assert from "node:assert/strict";
import { extLoop, roofPlan, buildRoof } from "../roof3d.js";
import { mesh3d, estimate as stats } from "../cad.js";

const ext = (pts) => pts.map((a, i) => { const b = pts[(i + 1) % pts.length]; return { x1: a[0], y1: a[1], x2: b[0], y2: b[1], thickness: 400, type: "ext", openings: [] }; });
const L = ext([[0, 0], [14000, 0], [14000, 9000], [6000, 9000], [6000, 15000], [0, 15000]]); // hovedhus 14×9 + fløj 6×6 mod nord

test("omridset findes fra ydervæggene – også når de er tegnet i tilfældig rækkefølge", () => {
  const lp = extLoop({ walls: [L[3], L[0], L[5], L[2], L[1], L[4]] });
  assert.equal(lp.length, 6);
  assert.equal(extLoop({ walls: [{ x1: 0, y1: 0, x2: 3000, y2: 3000, type: "ext" }] }), null);
});

test("L-hus: to tage, fløjens rygning løber væk fra hovedhuset og møder hovedtaget i en skotrende", () => {
  const m = { wallHeight: 2600, walls: L, roof: { type: "gable", pitch: 30, overhang: 500 } };
  const pl = roofPlan(m);
  assert.equal(pl.parts.length, 2);
  const [main, wing] = pl.parts;
  assert.equal(main.axis, "x"); assert.equal(wing.axis, "y"); assert.equal(wing.kind, "gable");
  const mesh = mesh3d(m);
  const roofV = mesh.groups.roof.flatMap((fi) => mesh.faces[fi].v.map((k) => mesh.vertices[k]));
  // intet tag over det tomme hjørne (x 6–14 m, y 9–15 m)
  assert.ok(!roofV.some(([x, y]) => x > 7000 && y > 10000), "tag over det tomme hjørne");
  // fløjens rygning er lavere end hovedhusets og ender inde i hovedtaget (ikke ved væggen)
  const maxZ = Math.max(...roofV.map((v) => v[2])), wingRidge = roofV.filter(([x, , ]) => x > 2900 && x < 3100).map((v) => v[2]);
  assert.ok(Math.max(...wingRidge) < maxZ);
  assert.ok(roofV.some(([x, y, z]) => Math.abs(x - 3000) < 5 && y < 9000 && y > 5000 && Math.abs(z - Math.max(...wingRidge)) < 5), "skotrenden når ind i hovedtaget");
  // gulvet har ikke en plade i hjørnet
  const slabV = mesh.groups.slab.flatMap((fi) => mesh.faces[fi].v.map((k) => mesh.vertices[k]));
  assert.ok(!slabV.some(([x, y]) => x > 7000 && y > 10000));
  // gavltrekanter findes, og tagsten-linjer genereres
  assert.ok(mesh.lines.roof.length > 20);
  assert.equal(stats(m).footprintArea, 162);
});

test("lille fremspring (karnap) får ensidigt tag, fladt tag følger formen", () => {
  const bay = ext([[0, 0], [12000, 0], [12000, 8000], [7000, 8000], [7000, 9500], [4000, 9500], [4000, 8000], [0, 8000]]);
  const pl = roofPlan({ wallHeight: 2600, walls: bay, roof: { type: "gable", pitch: 25 } });
  assert.equal(pl.parts[1].kind, "mono");
  const fl = roofPlan({ wallHeight: 2600, walls: L, roof: { type: "flat" } });
  assert.ok(fl.parts.every((p) => p.kind === "flat"));
  const faces = []; const r = buildRoof({ wallHeight: 2600, walls: L, roof: { type: "flat", overhang: 300 } }, fl, (x, y, z) => faces.push([x, y, z]) - 1, () => {});
  assert.ok(r.area > 160 && r.area < 185, String(r.area));
});

test("valmtag og et simpelt rektangel virker stadig", () => {
  const R = ext([[0, 0], [10000, 0], [10000, 8000], [0, 8000]]);
  const mesh = mesh3d({ wallHeight: 2600, walls: R, roof: { type: "hip", pitch: 30 } });
  assert.ok(mesh.groups.roof.length >= 4);
  assert.equal(mesh3d({ wallHeight: 2600, walls: R, roof: { type: "gable", pitch: 30 } }).groups.roof.length, 2);
});

test("tegningerne følger det sammensatte tag: facade, snit og detaljesnit", async () => {
  const { facadeProSVG } = await import("../cad-plan.js");
  const { detailSectionSVG } = await import("../cad-build.js");
  const { section } = await import("../cad.js");
  const m = { units: "mm", wallHeight: 2600, walls: L, roof: { type: "gable", pitch: 30, overhang: 500 } };
  // nord: fløjens gavl står foran hovedtaget → mindst to tagflader + en gavl i opstalten
  const nord = facadeProSVG(m, "north");
  assert.ok((nord.match(/<polygon/g) || []).length >= 5, "for få flader i nordfacaden");
  assert.match(nord, /14,4\d m|14,8\d m|14,\d\d m/);
  // snit på tværs gennem både hovedhus og fløj: profilen falder fra hovedhusets kip til fløjens lavere rygning
  const s = section(m, "x", 0.2), zs = s.outline.map((p) => p[1]);
  assert.ok(Math.max(...zs) > 5000 && zs.some((z) => z > 3500 && z < 5000));
  const det = detailSectionSVG(m, { axis: "x", frac: 0.2 });
  assert.match(det, /hovedhuset og fløjen/);
});

test("tagrapport: flader, hældning, kantlængder, spild og materialer", async () => {
  const { roofReport, roofReportSVG } = await import("../roof3d.js");
  const R = ext([[0, 0], [10000, 0], [10000, 8000], [0, 8000]]);
  // simpelt sadeltag 30°, udhæng 0,5 m: to flader á 11 m × (4,5/cos30) = 57,2 m²
  const r = roofReport({ wallHeight: 2600, walls: R, roof: { type: "gable", pitch: 30, overhang: 500 } });
  assert.equal(r.flader.length, 2); assert.ok(Math.abs(r.areal - 114.3) < 0.6, String(r.areal));
  assert.deepEqual(r.flader.map((f) => f.haeldning), [30, 30]); assert.deepEqual(r.flader.map((f) => f.retning).sort(), ["N", "S"]);
  assert.equal(r.kanter.ridge.m, 11); assert.equal(r.kanter.eave.m, 22); assert.equal(r.kanter.rake.antal, 4); assert.ok(Math.abs(r.kanter.rake.m - 4 * 4.5 / Math.cos(Math.PI / 6)) < 0.2);
  assert.ok(!r.kanter.valley && !r.kanter.hip); assert.equal(r.spild_pct, 8);
  assert.ok(r.materialer.find((x) => /Tagsten/.test(x.post)).maengde > 1150);
  // L-hus: fire flader, to skotrender; valm: grater
  const l = roofReport({ wallHeight: 2600, walls: L, roof: { type: "gable", pitch: 30, overhang: 500 } });
  assert.equal(l.flader.length, 4); assert.equal(l.kanter.valley.antal, 2); assert.ok(l.spild_pct > 8);
  const h = roofReport({ wallHeight: 2600, walls: R, roof: { type: "hip", pitch: 30, overhang: 500 } });
  assert.equal(h.kanter.hip.antal, 4); assert.equal(h.flader.length, 4); assert.ok(!h.kanter.rake);
  const f = roofReport({ wallHeight: 2600, walls: R, roof: { type: "flat", overhang: 300 } });
  assert.equal(f.flader[0].haeldning, 0); assert.match(f.materialer[0].post, /Tagpap/);
  assert.match(roofReportSVG(l), /Skotrende/);
});

test("tagrapport: fløjens tag tæller ikke dobbelt hvor det skærer ind i hovedtaget", async () => {
  const { roofReport } = await import("../roof3d.js");
  const l = roofReport({ wallHeight: 2600, walls: L, roof: { type: "gable", pitch: 30, overhang: 500 } });
  // hovedhus 14×9 + fløj 6×6 med 0,5 m udhæng: vandret ca. (15×10 + 7×6,5 − overlap) ⇒ skrå flade ≈ grundflade med udhæng / cos30
  const plan = 15 * 10 + 7 * 6.5 - 0.5 * 7, forventet = plan / Math.cos(Math.PI / 6);
  assert.ok(Math.abs(l.areal - forventet) / forventet < 0.06, `${l.areal} mod ca. ${forventet.toFixed(1)}`);
  assert.ok(l.flader[0].areal !== l.flader[1].areal, "hovedtagets to flader skal være forskellige");
});
