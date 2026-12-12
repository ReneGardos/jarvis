import { test } from "node:test";
import assert from "node:assert/strict";
import { demoHouse, toDXF } from "../cad.js";
import { dxfToModel, parseDXF, unitScale, mergeRuns } from "../dxf-import.js";

const len = (w) => Math.hypot(w.x2 - w.x1, w.y2 - w.y1);

test("rundtur: Jarvis' egen DXF læses tilbage til samme hus (vægge, tykkelser, døre og vinduer)", () => {
  const src = demoHouse();
  const { model: m, check, stats } = dxfToModel(toDXF(src));
  assert.ok(check.ok, JSON.stringify(check));
  assert.equal(stats.walls, 6); assert.equal(stats.ext, 4);
  const ext = m.walls.filter((w) => w.type === "ext"), int = m.walls.filter((w) => w.type === "int");
  assert.ok(ext.every((w) => w.thickness === 300) && int.every((w) => w.thickness === 108));
  assert.deepEqual(ext.map(len).sort((a, b) => a - b), [8000, 8000, 10000, 10000]);
  const ops = m.walls.flatMap((w) => w.openings);
  const want = src.walls.flatMap((w) => w.openings);
  assert.equal(ops.length, want.length);                                           // alle vinduer og døre kommer med
  assert.equal(ops.filter((o) => o.type === "window").length, want.filter((o) => o.type === "window").length);
  assert.deepEqual(ops.map((o) => o.width).sort(), want.map((o) => o.width).sort());
  assert.ok(ops.some((o) => o.type === "window" && o.width === 1500));
  assert.deepEqual(m.labels.map((l) => l.text).sort(), ["Bad", "Koekken", "Stue", "Vaerelse"]);
});

test("andre programmer: LWPOLYLINE i meter, lag 'A-WALL', én enkelt linje pr. væg, æ/ø/å i tekst", () => {
  const poly = (pts, layer, closed = 1) => `0\nLWPOLYLINE\n8\n${layer}\n90\n${pts.length}\n70\n${closed}\n` + pts.map(([x, y]) => `10\n${x}\n20\n${y}\n`).join("");
  const dxf = `0\nSECTION\n2\nHEADER\n9\n$INSUNITS\n70\n6\n0\nENDSEC\n0\nSECTION\n2\nENTITIES\n` +
    poly([[0, 0], [6, 0], [6, 4], [0, 4]], "A-WALL") + `0\nLINE\n8\nA-WALL\n10\n3\n20\n0\n11\n3\n21\n4\n` +
    `0\nTEXT\n8\nTEKST\n10\n1\n20\n2\n40\n0.2\n1\nK\\U+00F8kken\n0\nTEXT\n8\nDIM\n10\n3\n20\n-0.5\n40\n0.2\n1\n6000\n0\nENDSEC\n0\nEOF\n`;
  const p = parseDXF(dxf);
  assert.equal(p.units, 6); assert.equal(p.lines.length, 5);
  const { model: m, stats } = dxfToModel(dxf);
  assert.equal(stats.scale, 1000); assert.equal(stats.walls, 5); assert.equal(stats.ext, 4);
  assert.ok(m.walls.some((w) => w.type === "int" && w.x1 === 3000 && len(w) === 4000));
  assert.deepEqual(m.labels.map((l) => l.text), ["Køkken"]);                  // målet "6000" er ikke et rum
});

test("huller i en væglinje bliver til åbninger; ukendt enhed gættes ud fra størrelsen", () => {
  const runs = mergeRuns([{ o: "h", c: 0, s: 0, e: 2000 }, { o: "h", c: 1, s: 3000, e: 9000 }]);
  assert.equal(runs.length, 1); assert.deepEqual(runs[0].gaps, [[2000, 3000]]);
  assert.equal(unitScale(0, [{ a: [0, 0], b: [12, 0] }]), 1000);
  assert.equal(unitScale(0, [{ a: [0, 0], b: [1200, 0] }]), 1);
  assert.equal(unitScale(0, [{ a: [0, 0], b: [950, 0] }]), 10);
});

test("tom eller skæv DXF giver en forståelig fejl", () => {
  assert.throws(() => dxfToModel("0\nSECTION\n2\nENTITIES\n0\nENDSEC\n0\nEOF\n"), /ingen streger/);
  const skew = `0\nSECTION\n2\nENTITIES\n0\nLINE\n8\n0\n10\n0\n20\n0\n11\n1000\n21\n900\n0\nLINE\n8\n0\n10\n0\n20\n0\n11\n500\n21\n900\n0\nENDSEC\n0\nEOF\n`;
  assert.throws(() => dxfToModel(skew), /retvinklede/);
});
