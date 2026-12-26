import test from "node:test";
import assert from "node:assert/strict";
import * as F from "../fri-form.js";
const near = (a, b, t, s = "") => assert.ok(Math.abs(a - b) <= t, `${s} ${a} ≠ ${b}`);
const FORMER = { trapez: [[0, 0], [9000, 0], [11000, 6000], [0, 6000]], fløj45: [[0, 0], [9000, 0], [14000, 5000], [9800, 9200], [6000, 5400], [0, 5400]], karnap: [[0, 0], [3000, 0], [4000, -1200], [6000, -1200], [7000, 0], [12000, 0], [12000, 7000], [0, 7000]], afskåret: [[0, 0], [8000, 0], [10000, 2000], [10000, 7000], [0, 7000]], ottekant: Array.from({ length: 8 }, (_, i) => [5000 * Math.cos((i * Math.PI) / 4 + 0.2), 5000 * Math.sin((i * Math.PI) / 4 + 0.2)]), trekant: [[0, 0], [10000, 0], [3000, 8000]], L: [[0, 0], [12000, 0], [12000, 6000], [7000, 6000], [7000, 13000], [0, 13000]], U: [[0, 0], [14000, 0], [15000, 9000], [10000, 9000], [9500, 5000], [5000, 5000], [5000, 9000], [0, 9000]] };
export const hus = (P, x = {}) => ({ units: "mm", wallHeight: 2500, walls: P.map((p, i) => ({ x1: p[0], y1: p[1], x2: P[(i + 1) % P.length][0], y2: P[(i + 1) % P.length][1], thickness: 300, type: "ext", openings: [] })), labels: [], roof: { type: "gable", pitch: 30, overhang: 400 }, ...x });
test("skelettet: fladerne dækker hele huset præcis én gang, i alle former", () => {
  for (const [k, P] of Object.entries(FORMER)) { const S = F.skelet(P); assert.ok(S, k); assert.equal(S.length, P.length); near(S.reduce((s, f) => s + F.polyAreal(f.pts), 0) / F.polyAreal(P), 1, 0.004, k);
    let u = 7; const r = () => (u = (u * 16807) % 2147483647) / 2147483647, X = P.map((p) => p[0]), Y = P.map((p) => p[1]); for (let i = 0; i < 300; i++) { const x = Math.min(...X) + r() * (Math.max(...X) - Math.min(...X)), y = Math.min(...Y) + r() * (Math.max(...Y) - Math.min(...Y)), n = S.filter((f) => F.iPolygon(f.pts, x, y)).length; assert.equal(n, F.iPolygon(P, x, y) ? 1 : 0, `${k} ${x} ${y}`); } }
});
test("skelettet på en firkant giver en rygning midt i, 45° inde fra enderne", () => { const S = F.skelet([[0, 0], [10000, 0], [10000, 6000], [0, 6000]]), lang = S[0].pts; near(lang[2][0], 7000, 3); near(lang[2][1], 3000, 3); near(lang[3][0], 3000, 3); assert.equal(S[1].pts.length, 3); });
test("sadeltag på et hus med skrå gavl: vandret rygning helt ud til begge gavle", () => {
  const T = F.friTag(hus(FORMER.trapez), 2500, 400), K = F.tagKanter(T); assert.equal(T.flader.length, 2); assert.equal(T.gavle.size, 2); assert.equal(K.ridge.length, 1); assert.equal(K.eave.length, 2); assert.equal(K.rake.length, 4); near(K.ridge[0].a[2], 2500 + Math.tan(Math.PI / 6) * 3400, 3); near(K.ridge[0].a[2], K.ridge[0].b[2], 3); assert.equal(F.gavlflader(T, 2500).filter((g) => g.top.length === 3).length, 2);
});
test("valm, pult og fladt tag; højden passer med afstanden til tagkanten", () => {
  for (const P of Object.entries(FORMER).filter(([k]) => k !== "L").map(([, P]) => P)) for (const type of ["gable", "hip", "mono", "flat"]) { const T = F.friTag(hus(P, { roof: { type, pitch: 25, overhang: 300 } }), 2600, 450); assert.ok(T, type); for (const f of T.flader) for (const p of f.pts) near(T.z(p[0], p[1]) ?? p[2], p[2], 60, type); assert.ok(T.flader.every((f) => f.pts.every((p) => p[2] >= 2599))); }
});
test("gering: siderne mødes i ét punkt i et skævt hjørne, og rette hjørner røres ikke", () => {
  const m = hus(FORMER.trapez); assert.equal(F.gering(hus([[0, 0], [9000, 0], [9000, 6000], [0, 6000]]), hus([[0, 0], [9000, 0], [9000, 6000], [0, 6000]]).walls[0]), null);
  const [a, b] = m.walls, ga = F.gering(m, a), gb = F.gering(m, b), side = (w, o, ende, k) => { const u = [(w.x2 - w.x1) / Math.hypot(w.x2 - w.x1, w.y2 - w.y1), (w.y2 - w.y1) / Math.hypot(w.x2 - w.x1, w.y2 - w.y1)], s = ende ? 1 : -1, p = ende ? [w.x2, w.y2] : [w.x1, w.y1]; return [p[0] - u[1] * o + s * u[0] * k * o, p[1] + u[0] * o + s * u[1] * k * o]; };
  for (const o of [150, -150]) { const p = side(a, o, true, ga[1]), q = side(b, o, false, gb[0]); near(p[0], q[0], 0.5); near(p[1], q[1], 0.5); }
});
test("rum som polygoner: areal på komma med en skrå skillevæg", () => {
  const m = hus(FORMER.trapez); m.walls.push({ x1: 5000, y1: 0, x2: 6500, y2: 6000, thickness: 108, type: "int", openings: [] }); const R = F.rumPolygoner(m).sort((a, b) => b.areal - a.areal); assert.equal(R.length, 2);
  const h = 5.7, c = Math.hypot(1.5, 6) / 6, d = Math.hypot(2, 6) / 6, x = (y) => 5 + 0.25 * y, y = (v) => 9 + v / 3; const A1 = h * (x(3) - 0.054 * c - 0.15), A2 = h * (y(3) - 0.15 * d - x(3) - 0.054 * c); near(R[0].areal, A1, 0.02); near(R[1].areal, A2, 0.02); for (const r of R) assert.equal(r.poly.length, 4);
});
test("trekanter dækker polygonen", () => { for (const P of Object.values(FORMER)) near(F.trekanter(P).reduce((s, t) => s + F.polyAreal(t.map((i) => P[i])), 0), F.polyAreal(P), 1); });
import { applyBuild } from "../cad-build.js";
import { estimate, mesh3d, toDXF, validateModel, wallBoxes } from "../cad.js";
import { detectRooms, sheetSVG } from "../cad-plan.js";
import { karnap, skaerHjoerne, skraaFraTekst } from "../skraa-ord.js";
import { dxfToModel } from "../dxf-import.js";
import { polar, addWall } from "../cad-edit.js";
import { toBIM, fromIFC, parseSTEP } from "../bim.js";
import { drawingSet } from "../tegningssaet.js";
import { roofReport } from "../roof3d.js";
import { wallSkins } from "../finishes.js";
const w = (x1, y1, x2, y2, type = "int", openings = []) => ({ x1, y1, x2, y2, type, thickness: type === "int" ? 108 : 300, openings }), kasse = () => { const m = hus([[0, 0], [12000, 0], [12000, 7000], [0, 7000]]); m.walls.push(w(7000, 0, 7000, 7000)); m.labels = [{ x: 3000, y: 3500, text: "Stue" }, { x: 9500, y: 3500, text: "Værelse" }]; m.walls[0].openings = [{ type: "door", pos: 9500, width: 900, height: 2100, sill: 0 }]; return m; };
test("mængder: areal, gulvplade og tag følger den skrå form", () => {
  for (const [k, P] of Object.entries(FORMER)) { const m = hus(P), q = estimate(m), A = F.polyAreal(P) / 1e6; near(q.footprintArea, A, 0.06, k); if (k === "L") continue; const M = mesh3d(m), ar = (g, i2) => M.groups[g].reduce((s, f) => { const v = M.faces[f].v.map((i) => M.vertices[i]); return s + Math.abs(F.polyAreal([v[0], v[1], v[2]])); }, 0) / 1e6; near(ar("slab"), A, 0.05, k); near(ar("roof"), F.polyAreal(F.forskyd(P, 400)) / 1e6, 0.4, k); near(q.roofArea * Math.cos(Math.PI / 6), F.polyAreal(F.forskyd(P, 400)) / 1e6, 0.5, k); near(roofReport(m).grundareal, A, 0.06); assert.ok(validateModel(m).ok); }
});
test("karnap og afskåret hjørne med ord", () => {
  const m = kasse(), r = skraaFraTekst("Sæt en karnap på stuen mod syd, 3 m bred og 1 m dyb", m); assert.ok(r.changed, r.tekst); assert.equal(r.m.walls.length, 9); const S = r.m.walls.filter(F.erSkraa); assert.equal(S.length, 2); near(estimate(r.m).footprintArea, 84 + (3 + 1.2) / 2, 0.1); assert.equal(detectRooms(r.m).length, 2); near(detectRooms(r.m).find((x) => x.name === "Stue").area, 6.796 * 6.7 + 2, 0.6); assert.equal(r.m.walls.flatMap((x) => x.openings).filter((o) => o.type === "window").length, 3); assert.equal(m.walls.length, 5);
  assert.ok(F.friTag(r.m, 2500, 400).gavle.size === 2, "gavlene bliver"); const h = skraaFraTekst("skær hjørnet mod sydvest af med 2 m", m); assert.ok(h.changed, h.tekst); near(estimate(h.m).footprintArea, 82, 0.06); near(h.m.walls.find(F.erSkraa).x1 + h.m.walls.find(F.erSkraa).y1, 2000, 1);
  for (const s of ["hvad koster en karnap?", "gør stuen større", "fjern karnappen", "flyt døren til hjørnet"]) assert.equal(skraaFraTekst(s, m), null, s); assert.match(skraaFraTekst("skær hjørnet mod nordøst af med 9 m", m).tekst, /for kort/); assert.throws(() => karnap(m, 0, { pos: 7000 }), /skillevæg/i); assert.throws(() => skaerHjoerne(m, [5, 5000], 1000), /to ydervægge/);
});
test("tegn frit: lås til hver 15°, og addWall bevarer vinklen", () => { const p = polar([0, 0], [3000, 2950]); near(p[0], p[1], 0.01); near(Math.hypot(...p) % 10, 0, 0.01); assert.deepEqual(polar([0, 0], [3000, 1200]), [3000, 1200]); const n = addWall({ walls: [] }, [0, 0], [3000, 3000], "ext", 300, true); assert.equal(n.walls[0].y2, 3000); assert.equal(addWall({ walls: [] }, [0, 0], [3000, 900]).walls[0].y2, 0); });
test("tegningssæt, ark, BIM og vægflader på et hus med 45° fløj", () => {
  let m = hus(FORMER.fløj45); m.walls.push(w(9000, 0, 6000, 5400)); m.labels = [{ x: 3000, y: 2700, text: "Stue" }, { x: 9800, y: 5000, text: "Værelse" }]; m.walls[2].openings = [{ type: "window", pos: 3000, width: 1500, height: 1200, sill: 900 }]; { const b = applyBuild(m, {}); m = b.m || b; }
  const S = drawingSet(m, { images: false }); assert.ok(S.ark.length > 25); assert.ok(!S.ark.some((a) => /NaN|undefined/.test(a.svg))); assert.ok(!S.mangler.some((x) => /spær|tag/i.test(x)), S.mangler.join()); assert.ok(!/NaN|undefined/.test(sheetSVG(m)));
  const f = toBIM(m), D = parseSTEP(f), af = (t) => [...D.values()].filter((e) => e.t === t); assert.equal(af("IFCARBITRARYCLOSEDPROFILEDEF").length, 3); near(fromIFC(f).m.walls.length, m.walls.length, 0); const R = detectRooms(m).find((r) => r.name === "Værelse"), k = wallSkins(m, R); assert.ok(k.some((s) => s.side === "skraa" && s.z0 > 1000), "over vinduet"); near(k.reduce((s, q) => s + (q.b - q.a) * (q.z1 - q.z0), 0) / 1e6, (R.poly.reduce((s, p, i) => s + Math.hypot(R.poly[(i + 1) % R.poly.length][0] - p[0], R.poly[(i + 1) % R.poly.length][1] - p[1]), 0) * (m.wallHeight || 2500)) / 1e6 - 1.8, 0.6);
  for (const b of wallBoxes(m)) assert.ok(b.corners.flat().every(Number.isFinite));
});
test("DXF med skrå vægge: to streger pr. væg bliver til vægge i rigtig vinkel med vindue, og hjørnerne lukker", () => {
  const P = FORMER.trapez, Y = F.forskyd(P, 150), I = F.forskyd(P, -150), L = [], LN = (a, b) => L.push(`0\nLINE\n8\nA-WALL\n10\n${a[0]}\n20\n${a[1]}\n11\n${b[0]}\n21\n${b[1]}\n`); for (const Q of [Y, I]) Q.forEach((a, i) => { const b = Q[(i + 1) % 4], l = Math.hypot(b[0] - a[0], b[1] - a[1]), u = [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; if (i !== 1) return LN(a, b); const c = [9000 + 2000 / 2, 3000], s = (c[0] - a[0]) * u[0] + (c[1] - a[1]) * u[1], q = (d) => [a[0] + u[0] * d, a[1] + u[1] * d]; LN(a, q(s - 600)); LN(q(s + 600), b); });
  const r = dxfToModel(`0\nSECTION\n2\nHEADER\n9\n$INSUNITS\n70\n4\n0\nENDSEC\n0\nSECTION\n2\nENTITIES\n${L.join("")}0\nENDSEC\n0\nEOF\n`), S = r.model.walls.filter(F.erSkraa); assert.equal(r.model.walls.length, 4); assert.equal(S.length, 1); assert.equal(S[0].type, "ext"); near(S[0].thickness, 300, 2); near((Math.atan2(Math.abs(S[0].y2 - S[0].y1), Math.abs(S[0].x2 - S[0].x1)) * 180) / Math.PI, 71.565, 0.1); assert.equal(S[0].openings.length, 1); near(S[0].openings[0].width, 1200, 2);
  assert.ok(F.friLoop(r.model), JSON.stringify(r.model.walls.map((q) => [q.x1, q.y1, q.x2, q.y2]))); near(estimate(r.model).footprintArea, 60, 0.8); assert.equal((r.model.detalje || []).length, 0);
});

test("afskåret hjørne: gavlene ligger over for hinanden eller slet ikke – aldrig på to sider af samme hjørne", () => { const T = F.friTag(hus(FORMER.afskåret), 2500, 400); assert.ok(![...T.gavle].some((a) => [...T.gavle].some((b) => a !== b && (b - a + 5) % 5 === 2 && a === 2))); assert.ok(F.friTag(hus(FORMER.trapez), 2500, 400).gavle.size === 2); });
