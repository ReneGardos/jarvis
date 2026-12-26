import test from "node:test";
import assert from "node:assert/strict";
import { foresp, hentNaboer, laesNaboer, latLon32, naboForm, naboerITegning, skoen, utm32 } from "../nabohuse.js";

test("naboer: bredde/længde og UTM32 passer med kendte punkter og med hinanden", () => {
  const [x, y] = utm32(55.0, 9.0); assert.ok(Math.abs(x - 500000) < 0.01); assert.ok(Math.abs(y - 6094791.42) < 0.5, String(y));   // meridianbuen til 55° × 0,9996
  for (const p of [[691875.6, 6177715.0], [450000, 6300000], [575000, 6100000]]) { const q = utm32(...latLon32(...p)); assert.ok(Math.hypot(q[0] - p[0], q[1] - p[1]) < 0.01); }
});

const kvad = (x, y, w, d) => { const g = [[x, y], [x + w, y], [x + w, y + d], [x, y + d], [x, y]].map(([a, b]) => { const [lat, lon] = latLon32(a, b); return { lat, lon }; }); return g; };
const svar = { elements: [{ type: "way", id: 1, tags: { building: "house" }, geometry: kvad(500040, 6200000, 12, 8) }, { type: "way", id: 2, tags: { building: "garage" }, geometry: kvad(500060, 6200000, 6, 4) }, { type: "way", id: 3, tags: { building: "yes" }, geometry: kvad(500000, 6200000, 10, 8) },
  { type: "relation", id: 4, tags: { building: "apartments", "building:levels": "4" }, members: [{ role: "outer", geometry: kvad(500000, 6200050, 40, 11) }, { role: "inner", geometry: kvad(500005, 6200052, 2, 2) }] }, { type: "way", id: 5, tags: { building: "yes" }, geometry: kvad(500000, 6200000, 3, 3).slice(0, 4) }] };
const m = { units: "mm", wallHeight: 2600, items: [], walls: [[0, 0, 10000, 0], [10000, 0, 10000, 8000], [10000, 8000, 0, 8000], [0, 8000, 0, 0]].map(([x1, y1, x2, y2]) => ({ x1, y1, x2, y2, thickness: 300, type: "ext", openings: [] })), site: { frame: { cx: 500000, cy: 6200000, theta: 0, sx: 0, sy: 0 } } };

test("naboer: kortets svar læses, eget hus springes over, og naboen står det rigtige sted i mm", () => {
  const L = laesNaboer(svar); assert.deepEqual(L.map((b) => b.id), ["1", "2", "3", "4"]);
  const N = naboerITegning(m, L); assert.deepEqual(N.map((n) => n.id), ["1", "4", "2"]);
  assert.ok(Math.hypot(N[0].midt[0] - 46000, N[0].midt[1] - 4000) < 30, String(N[0].midt)); assert.ok(Math.abs(N[0].m2 - 96) < 0.5);
  assert.equal(naboerITegning({ walls: m.walls }, L).length, 0);
  assert.equal(naboerITegning({ ...m, site: { ...m.site, grundPts: [[-5000, -5000], [55000, -5000], [55000, 20000], [-5000, 20000]] } }, L).some((n) => n.id === "1"), false, "bygninger på egen grund er allerede tegnet");
});

test("naboer: højde og tag er rimelige skøn, og L-huse og skæve omrids får tag", () => {
  assert.equal(skoen({ type: "house" }, 120, 8).form, "gable"); assert.equal(skoen({ type: "apartments", etager: 4 }, 440, 11).mur, 11200); assert.equal(skoen({ type: "warehouse" }, 2000, 30).form, "flat"); assert.ok(skoen({ type: "garage" }, 24, 4).lille); assert.equal(skoen({ h: 9 }, 120, 8).skoen, false);
  const mm = (p) => p.map(([x, y]) => [x * 1000, y * 1000]), v = 0.4, drej = (p) => p.map(([x, y]) => [x * Math.cos(v) - y * Math.sin(v) + 50000, x * Math.sin(v) + y * Math.cos(v)]);
  for (const r of [[[0, 0], [12, 0], [12, 8], [0, 8]], [[0, 0], [14, 0], [14, 7], [7, 7], [7, 13], [0, 13]], [[0, 0], [12, 0.3], [11.8, 8.1], [-0.2, 7.9]]]) {
    const ring = drej(mm(r)), X = ring.map((p) => p[0]), Y = ring.map((p) => p[1]), F = naboForm({ ring, midt: [(Math.min(...X) + Math.max(...X)) / 2, (Math.min(...Y) + Math.max(...Y)) / 2], m2: 110, b: { type: "house" } });
    assert.ok(F.tag.length >= 18 && F.vaeg.length > 60 && F.form === "gable", JSON.stringify(r)); const z = F.tag.filter((_, i) => i % 3 === 2); assert.ok(Math.max(...z) > F.mur + 1500 && Math.max(...z) < F.mur + 6000);
    assert.ok([...F.tag, ...F.vaeg].every(Number.isFinite)); assert.equal(F.vinduer.filter((w) => w.doer).length, 1);
  }
});

test("naboer: svarer det første kort ikke, prøves det næste, og fejl giver null", async () => {
  let n = 0; const L = await hentNaboer(500000, 6200000, 125, async (u, o) => { n++; if (n === 1) return { ok: false }; assert.match(decodeURIComponent(o.body), /around:125,55\.9\d+,9\.0+/); return { ok: true, json: async () => svar }; }); assert.equal(n, 2); assert.equal(L.length, 4);
  assert.equal(await hentNaboer(510000, 6200000, 125, async () => { throw new Error("intet net"); }), null);
  assert.ok(!/undefined|NaN/.test(foresp(56, 9, 125)));
});
