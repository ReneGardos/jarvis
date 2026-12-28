import test from "node:test";
import assert from "node:assert/strict";
import { areal, bygninger, omrids } from "../omrids.js";
import { roofModels, roofPlan } from "../roof3d.js";

const v = (P, luk = true) => P.slice(0, luk ? undefined : -1).map((a, i) => { const b = P[(i + 1) % P.length]; return { x1: a[0], y1: a[1], x2: b[0], y2: b[1], type: "ext", thickness: 350, openings: [] }; });
const r = (x, y, w, d) => [[x, y], [x + w, y], [x + w, y + d], [x, y + d]], hus = (walls) => ({ walls, wallHeight: 2600, roof: { type: "gable", pitch: 25, overhang: 500 } }), m2 = (m) => omrids(m).map((P) => Math.round(areal(P) / 1e6));

test("omrids: hus og fritliggende carport er to bygninger, og imellem dem er der intet", () => {
  const m = hus([...v(r(0, 0, 12000, 9000)), ...v(r(16000, 0, 4000, 6000))]); assert.deepEqual(m2(m), [108, 24]); assert.equal(bygninger(m).length, 2);
  const T = roofModels(m); assert.equal(T.length, 2); for (const t of T) { const X = t.walls.flatMap((w) => [w.x1, w.x2]); assert.ok(Math.max(...X) <= 12000 || Math.min(...X) >= 16000, "taget må ikke gå hen over mellemrummet"); }
});
test("omrids: et L med en manglende væg bliver stadig et L", () => { const L = [[0, 0], [14000, 0], [14000, 6000], [7000, 6000], [7000, 12000], [0, 12000]]; for (let i = 0; i < L.length; i++) assert.deepEqual(m2(hus(v(L).filter((_, k) => k !== i))), [126], `væg ${i} mangler`); });
test("omrids: små huller lukkes, og en fritstående mur er ikke en bygning", () => {
  const w = v(r(0, 0, 10000, 8000)); w[0].x2 = 9600; assert.deepEqual(m2(hus(w)), [80]);
  assert.deepEqual(m2(hus([...v(r(0, 0, 10000, 8000)), { x1: 13000, y1: 0, x2: 13000, y2: 6000, type: "ext", thickness: 350 }])), [80]);
});
test("omrids: tomt og næsten tomt vælter ikke", () => { assert.deepEqual(omrids({ walls: [] }), []); assert.deepEqual(omrids(null), []); assert.equal(bygninger(hus(v(r(0, 0, 10000, 8000)).slice(0, 2))), null); });
test("tag: er en fløj bredere, end huset er dybt, lægges taget samlet – ellers stikker fløjens gavl op over hovedtaget", () => {
  const Z = [[0, 0], [9000, 0], [9000, 3000], [16000, 3000], [16000, 11000], [7000, 11000], [7000, 8000], [0, 8000]]; assert.ok(roofPlan(hus(v(Z))).fri);
  const T = [[0, 0], [14000, 0], [14000, 8000], [9000, 8000], [9000, 13000], [5000, 13000], [5000, 8000], [0, 8000]]; assert.ok(!roofPlan(hus(v(T))).fri, "en almindelig smal fløj beholder sin egen rygning");
});
