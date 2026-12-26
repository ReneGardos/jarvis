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

test("løse streger, cirkler og buer fra DXF kommer med på lag – mål og skravering gør ikke", async () => {
  const D = await import("../detalje.js"), L = (lag, x1, y1, x2, y2) => `0\nLINE\n8\n${lag}\n10\n${x1}\n20\n${y1}\n11\n${x2}\n21\n${y2}\n`, kasse = (lag, x0, y0, x1, y1) => L(lag, x0, y0, x1, y0) + L(lag, x1, y0, x1, y1) + L(lag, x1, y1, x0, y1) + L(lag, x0, y1, x0, y0);
  const dxf = "0\nSECTION\n2\nENTITIES\n" + kasse("A-WALL", 0, 0, 8000, 6000) + kasse("A-WALL", 300, 300, 7700, 5700)
    + L("EL", 1000, 1000, 2500, 2200) + `0\nCIRCLE\n8\nVVS\n10\n4000\n20\n3000\n40\n250\n` + `0\nARC\n8\nVVS\n10\n5000\n20\n3000\n40\n500\n50\n0\n51\n90\n`
    + `0\nLWPOLYLINE\n8\nINVENTAR\n90\n3\n70\n0\n10\n1000\n20\n4000\n10\n2000\n20\n4000\n10\n2000\n20\n5000\n` + L("A-DIM", 0, -500, 8000, -500) + L("HATCH", 10, 10, 50, 50) + "0\nENDSEC\n0\nEOF\n";
  const { model: m, stats } = dxfToModel(dxf); assert.equal(stats.walls, 4); assert.equal(stats.detaljer, 4); assert.equal(stats.lag, 3); assert.deepEqual(m.lag.map((l) => l.navn), ["Detaljer", "EL", "INVENTAR", "VVS"]);
  const [el, pl, ci, bu] = m.detalje; assert.equal(el.k, "linje"); assert.equal(ci.r, 250); assert.equal(pl.pts.length, 3, "polylinjen er samlet til én streg"); const b = D.bueData(bu); assert.ok(Math.abs(b.r - 500) < 2 && Math.abs(Math.abs(b.sw) - Math.PI / 2) < 0.01);
  const dx = ci.pts[0][0] - el.pts[0][0], dy = ci.pts[0][1] - el.pts[0][1]; assert.deepEqual([dx, dy], [3000, 2000]); assert.ok(D.detaljeSVG(m, { s: 10 }).includes("circle"));
  // Jarvis' egen DXF ind igen: det tegnede kommer tilbage, og vægge/åbninger bliver ikke til løse streger
  const src = dxfToModel(dxf).model, igen = dxfToModel(toDXF(src)); assert.equal(igen.stats.walls, 4); assert.ok(igen.stats.detaljer >= 4 && igen.stats.detaljer < 20, `detaljer ${igen.stats.detaljer}`);
});
