import test from "node:test";
import assert from "node:assert/strict";
import { demoHouse } from "../cad.js";
import { applyBuild, layersOf, uOf, DEFAULT_BUILD } from "../cad-build.js";
import { facadeProSVG } from "../cad-plan.js";
import * as D from "../design.js";
import * as E from "../cad-edit.js";

const house = () => applyBuild(demoHouse(), {});

test("stilpakke sætter tag, facade, vinduer og opbygning på én gang", () => {
  const m = D.applyDesign(house(), { style: "funkis" }, { buildFn: applyBuild });
  assert.equal(m.roof.type, "flat"); assert.equal(m.design.facade, "puds_hvid"); assert.equal(m.build.ext, "letbeton"); assert.equal(m.build.insMat, "eps");
  assert.ok(m.walls.flatMap((w) => w.openings || []).filter((o) => o.type !== "door").every((o) => o.style === "panorama"));
});

test("tagform skifter tagopbygning og retter en umulig tagdækning", () => {
  let m = D.applyDesign(house(), { cover: "tegl_roed" }, { buildFn: applyBuild });
  m = D.applyDesign(m, { roof: { type: "flat" } }, { buildFn: applyBuild });
  assert.equal(m.build.roof, "fladt"); assert.equal(m.design.cover, "tagpap");
  m = D.applyDesign(m, { roof: { type: "gable" } }, { buildFn: applyBuild });
  assert.equal(m.build.roof, "koldtloft"); assert.equal(m.roof.pitch, 35);
  assert.ok(D.designChecks({ ...m, design: { ...m.design, cover: "straa" }, roof: { type: "gable", pitch: 30 } }).some((c) => c.level === "bad"));
});

test("isoleringsmateriale ændrer λ og U-værdi", () => {
  const u1 = uOf({ ...DEFAULT_BUILD }, "ext").U, u2 = uOf({ ...DEFAULT_BUILD, insMat: "pir" }, "ext").U;
  assert.ok(u2 < u1);
  assert.match(layersOf({ ...DEFAULT_BUILD, insMat: "traefiber" }, "ext").find((l) => l.ins).navn, /Træfiber/);
});

test("vinduesfelter, mønstre, pris og facadetegning", () => {
  assert.equal(D.windowPanes("fag3", 0, 0, 2000, 1300).length, 3);
  assert.equal(D.windowPanes("dannebrog", 0, 0, 1200, 1300).length, 4);
  for (const f of Object.values(D.FACADES)) assert.match(D.facadePattern("x", f), /<pattern/);
  for (const c of Object.values(D.COVERS)) assert.match(D.coverPattern("y", c), /<pattern/);
  const m = D.applyDesign(house(), { style: "nordisk" }, { buildFn: applyBuild });
  const svg = facadeProSVG(m, "south");
  assert.match(svg, /#26272a/);
  const c = D.designCost(m, { extWallArea: 100, roofArea: 120, windowArea: 10, doors: 2 });
  assert.equal(c.rows.length, 4); assert.ok(c.total > 100000);
  assert.ok(D.windowU(m) < 1);
});

test("BricsCAD-ændringer: offset, drej, spejl, del, saml, forlæng og række", () => {
  let m = { walls: [{ x1: 0, y1: 0, x2: 4000, y2: 0, thickness: 300, type: "ext", openings: [{ pos: 1000, width: 800, height: 1200, sill: 900, type: "window" }] }, { x1: 6000, y1: -2000, x2: 6000, y2: 2000, thickness: 300, type: "ext", openings: [] }] };
  assert.equal(E.offsetWall(m, 0, 500).walls[2].y1, 500);
  const r = E.rotateWall(m, 0, 90).walls[0]; assert.equal(r.x1, 2000); assert.equal(r.y1, -2000);
  assert.equal(E.mirrorWalls(m, { axis: "x", at: 0, idx: [0] }).walls[2].x1, -4000);
  const b = E.breakWall(m, 0, 2500); assert.equal(b.walls.length, 3); assert.equal(b.walls[0].x2, 2500); assert.equal(b.walls[0].openings.length, 1);
  const j = E.joinWalls(b, 0, 1); assert.equal(j.walls[0].x2, 4000); assert.equal(j.walls[0].openings.length, 1);
  assert.equal(E.extendWall(m, 0, 2).walls[0].x2, 6000);
  assert.equal(E.arrayWall(m, 0, 3, 1000).walls.length, 5);
  assert.throws(() => E.breakWall(m, 0, 1000));
  assert.deepEqual(E.parseCommand("ar 4x600"), { kind: "edit", op: "array", count: 4, d: 600 });
  assert.equal(E.parseCommand("o 300").op, "offset"); assert.equal(E.parseCommand("mi y").axis, "y"); assert.equal(E.parseCommand("j").op, "join");
});

test("trim, hjørne, mållinjer, areal og tilvalg", () => {
  const m = { walls: [{ x1: 0, y1: 0, x2: 5000, y2: 0, thickness: 300, type: "ext", openings: [] }, { x1: 4000, y1: -1000, x2: 4000, y2: 3000, thickness: 300, type: "ext", openings: [] }] };
  assert.equal(E.trimWall(m, 0, 2).walls[0].x2, 4000);
  const f = E.filletWalls({ walls: [{ x1: 0, y1: 0, x2: 3000, y2: 0, type: "ext", thickness: 300, openings: [] }, { x1: 4000, y1: 500, x2: 4000, y2: 3000, type: "ext", thickness: 300, openings: [] }] }, 0, 1);
  assert.equal(f.walls[0].x2, 4000); assert.equal(f.walls[1].y1, 0);
  const d = E.addDim(m, [0, 0], [3000, 0]); assert.equal(d.dims.length, 1); assert.equal(E.dimLine(d.dims[0]).len, 3000);
  assert.equal(E.polyAreaM2([[0, 0], [4000, 0], [4000, 3000], [0, 3000]]).area, 12);
  assert.equal(E.parseCommand("tr").tool, "trim"); assert.equal(E.parseCommand("aa").tool, "area");
  let h = D.toggleAddon({ walls: [], roof: { type: "gable", pitch: 35 } }, "solceller"); h = D.toggleAddon(h, "terrasse"); h = D.setAddon(h, "solceller", 99);
  assert.equal(h.addons.find((a) => a.type === "solceller").n, 15);
  const pl = D.addonPlacements(h, { minX: 0, minY: 0, maxX: 10000, maxY: 8000, w: 10000, d: 8000 });
  assert.ok(pl.some((p) => p.kind === "pv" && p.tilt > 0) && pl.some((p) => p.kind === "deck"));
  assert.ok(D.designCost(h, { extWallArea: 1, roofArea: 1, windowArea: 1, doors: 1 }).rows.some((r) => /Solceller/.test(r.post)));
  assert.equal(D.toggleAddon(h, "terrasse").addons.length, 1);
});

test("kloakforslag og kloakplan", async () => {
  const K = await import("../kloak.js");
  const { bounds } = await import("../cad.js");
  const m = applyBuild(demoHouse(), {}), b = bounds(m);
  m.site = { grundPts: [[b.minX - 6000, b.minY - 9000], [b.maxX + 5000, b.minY - 9000], [b.maxX + 5000, b.maxY + 12000], [b.minX - 6000, b.maxY + 12000]], addrPt: [b.minX + 3000, b.minY - 9000] };
  assert.equal(K.streetSide(m), "S");
  const k = K.sewerProposal(m);
  assert.ok(k.forslag && k.ledninger.some((l) => l.type === "spildevand") && k.ledninger.some((l) => l.type === "regnvand"));
  assert.ok(k.broende.some((x) => x.type === "skelbroend") && k.broende.some((x) => x.type === "faskine") && k.broende.filter((x) => x.type === "tagbroend").length === 4);
  assert.ok(k.stik.y < b.minY - 5000);
  const q = K.sewerQuantities(k); assert.ok(q.total > 20000 && q.len.spildevand > 5);
  m.site.kloak = k; const svg = K.kloakPlanSVG(m); assert.match(svg, /Kloakplan – forslag/); assert.match(svg, /Skelbrønd/);
  assert.equal(K.sewerProposal(m, { regn: "vej" }).broende.some((x) => x.type === "faskine"), false);
});

test("luftfoto-omrids: pixels → UTM, BBR-skalering og fornuftstjek", async () => {
  const A = await import("../aerial.js");
  const px = [[334, 334], [434, 334], [434, 434], [334, 434]];
  assert.ok(A.plausibleRing(px, 768, 0.1));
  assert.equal(A.plausibleRing([[0, 0], [10, 0], [10, 10], [0, 10]], 768, 0.1), false);
  const ring = A.pxRingToUtm(px, [1000, 2000, 1076.8, 2076.8], 768, 100);
  const area = Math.abs(ring.reduce((s, a, i) => { const c = ring[(i + 1) % ring.length]; return s + a[0] * c[1] - c[0] * a[1]; }, 0)) / 2;
  assert.ok(Math.abs(area - 100) < 1, String(area));
});
