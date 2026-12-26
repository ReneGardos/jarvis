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

// ---------------- Rigtige filer: blokke, buer, splines, skjulte lag ----------------
import { splinePunkter } from "../dxf-import.js";
const P = (...a) => a.join("\n") + "\n", LN = (lag, x1, y1, x2, y2) => P(0, "LINE", 8, lag, 10, x1, 20, y1, 11, x2, 21, y2), INS = (navn, lag, x, y, o = {}) => P(0, "INSERT", 8, lag, 2, navn, 10, x, 20, y, ...Object.entries(o).flat());
const BLK = (navn, bx, by, body) => P(0, "BLOCK", 8, 0, 2, navn, 10, bx, 20, by) + body + P(0, "ENDBLK"), FIL = (ent, { blk = "", lag = "" } = {}) => P(0, "SECTION", 2, "HEADER", 9, "$INSUNITS", 70, 4, 0, "ENDSEC") + (lag ? P(0, "SECTION", 2, "TABLES") + lag + P(0, "ENDSEC") : "") + (blk ? P(0, "SECTION", 2, "BLOCKS") + blk + P(0, "ENDSEC") : "") + P(0, "SECTION", 2, "ENTITIES") + ent + P(0, "ENDSEC", 0, "EOF");
const taet = (a, b, t = 0.01) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < t, `${a} ≠ ${b}`));
test("blokke: flyttet, drejet, skaleret, spejlet, i rækker og inde i hinanden", () => {
  const blk = BLK("STREG", 100, 0, LN("0", 100, 0, 1100, 0)) + BLK("YDRE", 0, 0, INS("STREG", "0", 0, 500, { 50: 90 }));
  let d = parseDXF(FIL(INS("STREG", "Møbel", 5000, 2000), { blk })); taet([...d.lines[0].a, ...d.lines[0].b], [5000, 2000, 6000, 2000]); assert.equal(d.lines[0].layer, "Møbel"); assert.equal(d.lines[0].blk, "STREG");
  d = parseDXF(FIL(INS("STREG", "0", 0, 0, { 50: 90, 41: 2, 42: 2 }), { blk })); taet([...d.lines[0].a, ...d.lines[0].b], [0, 0, 0, 2000]);
  d = parseDXF(FIL(INS("STREG", "0", 0, 0, { 41: -1 }), { blk })); taet(d.lines[0].b, [-1000, 0]);
  d = parseDXF(FIL(INS("STREG", "0", 0, 0, { 70: 3, 71: 2, 44: 1500, 45: 700 }), { blk })); assert.equal(d.lines.length, 6); taet(d.lines.at(-1).a, [3000, 700]);
  d = parseDXF(FIL(INS("YDRE", "0", 1000, 0), { blk })); taet([...d.lines[0].a, ...d.lines[0].b], [1000, 500, 1000, 1500]); assert.equal(d.inserts.length, 1);
  assert.equal(parseDXF(FIL(INS("A", "0", 0, 0), { blk: BLK("A", 0, 0, INS("A", "0", 0, 0) + LN("0", 0, 0, 1, 1)) })).lines.length < 20, true);   // en blok, der kalder sig selv, hænger ikke
});
test("spejlet bue i en blok havner det rigtige sted", () => {
  const blk = BLK("B", 0, 0, P(0, "ARC", 8, 0, 10, 0, 20, 0, 40, 900, 50, 0, 51, 90)), q = parseDXF(FIL(INS("B", "0", 0, 0, { 41: -1 }), { blk })).arcs[0]; const v = ((q.a0 + 45) * Math.PI) / 180; assert.equal(((q.a1 - q.a0) % 360 + 360) % 360, 90); taet([Math.cos(v), Math.sin(v)], [-Math.SQRT1_2, Math.SQRT1_2]);
});
test("polylinje med bue, ellipse og spline bliver til kurver med rigtige mål", () => {
  let d = parseDXF(FIL(P(0, "LWPOLYLINE", 8, "K", 90, 2, 70, 0, 10, 0, 20, 0, 42, 1, 10, 2000, 20, 0))); const y = d.lines.flatMap((l) => [l.a[1], l.b[1]]); taet([Math.min(...y)], [-1000], 9); assert.ok(d.lines.every((l) => Math.abs(Math.hypot(l.b[0] - 1000, l.b[1]) - 1000) < 0.01));   // bulge 1 = halvcirkel mod uret
  d = parseDXF(FIL(P(0, "ELLIPSE", 8, "K", 10, 0, 20, 0, 11, 1000, 21, 0, 40, 0.5, 41, 0, 42, 6.283185307))); const xs = d.lines.map((l) => l.a[0]), ys = d.lines.map((l) => l.a[1]); taet([Math.max(...xs), Math.max(...ys)], [1000, 500]);
  const S = splinePunkter(3, [0, 0, 0, 0, 1, 1, 1, 1], [[0, 0], [0, 100], [100, 100], [100, 0]]); taet(S[0], [0, 0]); taet(S.at(-1), [100, 0]); taet(S[S.length >> 1], [50, 75]);
});
test("slukkede og frosne lag, layout-faner og DWG", () => {
  const lag = P(0, "TABLE", 2, "LAYER") + P(0, "LAYER", 2, "SLUKKET", 70, 0, 62, -7) + P(0, "LAYER", 2, "FROSSEN", 70, 1, 62, 7) + P(0, "ENDTAB"), d = parseDXF(FIL(LN("SLUKKET", 0, 0, 1, 1) + LN("FROSSEN", 0, 0, 1, 1) + LN("A", 0, 0, 9, 9) + P(0, "LINE", 67, 1, 8, "A", 10, 0, 20, 0, 11, 5, 21, 5), { lag }));
  assert.equal(d.lines.length, 1); assert.equal(d.skjulte, 2); assert.throws(() => parseDXF("AC1032\u0000\u0000"), /DWG/); assert.throws(() => parseDXF("AutoCAD Binary DXF\r\n"), /binært/);
});
test("hus med dørblok, møbelblok og beskrivelse: døren sidder i hullet, sofaen og teksten kommer med", () => {
  const W = (x1, y1, x2, y2) => LN("A-WALL", x1, y1, x2, y2), hus = W(0, 0, 3000, 0) + W(3900, 0, 8000, 0) + W(0, 300, 3000, 300) + W(3900, 300, 8000, 300) + W(0, 6000, 8000, 6000) + W(0, 5700, 8000, 5700) + W(0, 0, 0, 6000) + W(300, 0, 300, 6000) + W(8000, 0, 8000, 6000) + W(7700, 0, 7700, 6000);
  const blk = BLK("DOER_9M", 0, 0, LN("0", 0, 0, 0, 900) + P(0, "ARC", 8, 0, 10, 0, 20, 0, 40, 900, 50, 0, 51, 90)) + BLK("SOFA3", 0, 0, P(0, "LWPOLYLINE", 8, 0, 90, 4, 70, 1, 10, 0, 20, 0, 10, 2200, 20, 0, 10, 2200, 20, 900, 10, 0, 20, 900) + P(0, "TEXT", 8, 0, 10, 100, 20, 100, 40, 100, 1, "Sofa 3 pers."));
  const r = dxfToModel(FIL(hus + INS("DOER_9M", "0", 3000, 300) + INS("SOFA3", "Inventar2", 4000, 3000) + P(0, "MTEXT", 8, "Noter", 10, 1000, 20, 2000, 40, 150, 1, "{\\fArial|b0;Gulvvarme} i alle rum\\Pudføres af autoriseret installatør"), { blk })), O = r.model.walls.flatMap((w) => w.openings);
  assert.equal(r.stats.walls, 4); assert.equal(O.length, 1); assert.equal(O[0].type, "door"); assert.equal(O[0].width, 900); assert.equal(r.stats.blokke, 2);
  const N = r.model.detalje.filter((e) => e.k === "note").map((e) => e.tekst); assert.ok(N.includes("Sofa 3 pers.") && N.some((t) => t === "Gulvvarme i alle rum udføres af autoriseret installatør"), JSON.stringify(N)); const S = r.model.detalje.find((e) => e.k === "linje"); assert.equal(S.pts.length, 5); assert.equal(S.lag, "Inventar2"); assert.ok(!r.model.detalje.some((e) => e.k === "bue"));   // dørens slagbue tegnes af selve døren
});
