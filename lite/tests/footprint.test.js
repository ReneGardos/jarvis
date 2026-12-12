import { test } from "node:test";
import assert from "node:assert/strict";
import { frameOf, orthogonalize, insetRect, rectangles } from "../footprint.js";
import { houseFromDossier, footprintPlan, roofGroups, applyAerialAI } from "../ejendom.js";
import { bounds, estimate, mesh3d, validateModel } from "../cad.js";
import { detectRooms } from "../cad-plan.js";

// L-formet hus 14 × 9 m med fløj 6 × 5 m, drejet 20° og lidt støj – i UTM
const rot = (pts, deg, [ox, oy]) => { const a = (deg * Math.PI) / 180; return pts.map(([x, y]) => [ox + x * Math.cos(a) - y * Math.sin(a), oy + x * Math.sin(a) + y * Math.cos(a)]); };
const L = rot([[0, 0], [14, 0], [14, 9], [6, 9], [6, 14.02], [0.03, 14], [0, 9.01], [0, 4.5]], 20, [527000, 6254000]);

test("frame + retvinkling: drejning fundet, L-form med 6 hjørner", () => {
  const f = frameOf(L);
  assert.ok(Math.abs(f.deg - 20) < 0.5, `vinkel ${f.deg}`);
  const p = orthogonalize(L.map(f.fwd));
  assert.equal(p.length, 6);
  for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; assert.ok(a[0] === b[0] || a[1] === b[1], "retvinklet"); }
  const back = f.back(f.fwd(L[2])); assert.ok(Math.hypot(back[0] - L[2][0], back[1] - L[2][1]) < 1e-6);
});

test("indrykning og opdeling i rektangler", () => {
  const sq = [[0, 0], [10000, 0], [10000, 8000], [0, 8000]];
  assert.deepEqual(insetRect(sq, 200), [[200, 200], [9800, 200], [9800, 7800], [200, 7800]]);
  const rs = rectangles([[0, 0], [14000, 0], [14000, 9000], [6000, 9000], [6000, 14000], [0, 14000]]);
  assert.equal(rs.length, 2); assert.equal((rs[0].x1 - rs[0].x0) * (rs[0].y1 - rs[0].y0), 14000 * 9000);
});

test("hus fra omrids: rigtig form, fløj med dør, tag pr. del, udhuse", () => {
  const garage = rot([[18, 0], [24, 0], [24, 6], [18, 6]], 20, [527000, 6254000]);
  const d = { adresse: { adresse: "Testvej 1" }, bygninger: [{ bolig_m2: 140, bebygget_m2: 156, opfoert: 1985, tag: "Tegl", ydervaeg: "Mursten" }],
    fodaftryk: { hus: { ring: L }, udhuse: [{ type: "Garage", areal: 36, ring: garage }] } };
  const { model: m, notes } = houseFromDossier(d);
  assert.ok(validateModel(m).errors.length === 0, JSON.stringify(validateModel(m).errors));
  const ext = m.walls.filter((w) => w.type === "ext");
  assert.equal(ext.length, 6);
  const b = bounds({ walls: ext }), t = ext[0].thickness;
  assert.ok(Math.abs(b.w + t - 14000) <= 200 && Math.abs(b.d + t - 14000) <= 200, `${b.w} × ${b.d}`);
  assert.equal(m.roofParts.length, 2); assert.equal(roofGroups(m).length, 1, "ét sammenhængende tag"); assert.equal(mesh3d(roofGroups(m)[0]).roofParts, 2, "med to tagdele");
  assert.ok(ext.some((w) => w.openings.some((o) => o.type === "door")), "hoveddør bevaret");
  assert.ok(m.walls.some((w) => w.type === "int" && w.openings.some((o) => o.type === "door" && o.width >= 900)), "dør til fløjen");
  assert.equal(m.site.udhuse.length, 1); assert.equal(m.site.udhuse[0].pts.length, 4);
  assert.ok(notes[0].includes("kortets bygningsomrids"));
  const rooms = detectRooms(m); assert.ok(rooms.length >= 4, `${rooms.length} rum`);
  for (const g of roofGroups(m)) assert.ok(mesh3d(g).groups.roof.length > 0);
  assert.ok(estimate(m).footprintArea > 100);
});

test("AI-analyse af luftfoto: tag og bedste side", () => {
  const fp = footprintPlan([[0, 0], [12, 0], [12, 8], [0, 8]]);
  assert.equal(fp.rects.length, 1);
  const m0 = { walls: [{ x1: 0, y1: 0, x2: 12000, y2: 0, type: "ext" }, { x1: 12000, y1: 0, x2: 12000, y2: 8000, type: "ext" }], roof: { type: "gable", pitch: 30 }, build: { roof: "koldtloft" } };
  const { model: m, notes } = applyAerialAI(m0, { tag: { type: "valm", haeldning: 25, ryg: "langs", materiale: "røde tegl" }, tilbygning: { bedste_side: "syd" } });
  assert.equal(m.roof.type, "hip"); assert.equal(m.roof.pitch, 25); assert.equal(m.roof.ridgeAxis, "x");
  assert.equal(m.site.annexSide, "S"); assert.ok(notes[0].includes("valmtag"));
  assert.equal(applyAerialAI(m0, { tag: { type: "fladt" } }).model.build.roof, "fladt");
});
