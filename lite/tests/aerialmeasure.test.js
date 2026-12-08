import test from "node:test";
import assert from "node:assert/strict";
import { analyzeRoofPatch, classifyParts, unionRings, polyDist, dimsOf } from "../aerial-measure.js";

const noise = (u, v) => { const x = Math.sin(u * 12.9898 * 97 + v * 78.233 * 89) * 43758.5453; return (x - Math.floor(x)) * 0.03; };
test("tag: rygning langs x, langs y, valm og fladt", () => {
  // saddeltag med rygning langs x: lys sydflade (v<0.5), mørk nordflade, tagstensrækker langs x
  const gx = (u, v) => (v < 0.5 ? 0.7 : 0.4) + 0.06 * Math.sin(v * 140) + noise(u, v);
  let r = analyzeRoofPatch(gx, { longAxis: "y" }); assert.equal(r.type, "gable"); assert.equal(r.ridge, "x"); assert.ok(r.conf > 0.5);
  const gy = (u, v) => (u < 0.5 ? 0.65 : 0.35) + 0.06 * Math.sin(u * 140) + noise(u, v);
  r = analyzeRoofPatch(gy, { longAxis: "x" }); assert.equal(r.ridge, "y");
  // samme lys på begge flader (sol på langs) – tagstensrækkerne afgør
  const tex = (u, v) => 0.5 + 0.08 * Math.sin(u * 150) + noise(u, v);
  r = analyzeRoofPatch(tex, { longAxis: "x" }); assert.equal(r.ridge, "y");
  const hip = (u, v) => 0.5 + (v < 0.5 ? 0.15 : -0.1) + (u < 0.5 ? 0.12 : -0.12) + noise(u, v);
  assert.equal(analyzeRoofPatch(hip).type, "hip");
  const flat = (u, v) => 0.45 + noise(u, v);
  assert.equal(analyzeRoofPatch(flat).type, "flat");
});

const sq = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
test("bygninger: sammenbygget, garage efter mål, skur, nabo og BBR", () => {
  const d = { fodaftryk: { hus: { ring: sq(0, 0, 14, 9) }, udhuse: [
    { ring: sq(14, 2, 3, 4), areal: 12 }, { ring: sq(20, 0, 3.2, 6), areal: 19 }, { ring: sq(0, 14, 2.5, 3), areal: 7.5 }, { ring: sq(60, 0, 10, 8), areal: 80 }, { ring: sq(-10, 0, 3, 3.5), areal: 10.5 } ] },
    bygninger: [{ anvendelse: "Fritliggende enfamiliehus", bebygget_m2: 126 }, { anvendelse: "Carport", bebygget_m2: 10.5 }] };
  const p = classifyParts(d);
  assert.equal(p[0].sammenbygget, true); assert.equal(p[0].type, "Del af huset");
  assert.equal(p[1].type, "Garage"); assert.equal(p[2].type, "Udhus/skur"); assert.equal(p[3].type, "Naboens / ignorér");
  assert.equal(p[4].type, "Carport"); assert.ok(p[4].bbr);
  assert.equal(polyDist(sq(0, 0, 1, 1), sq(3, 0, 1, 1)), 2);
  assert.deepEqual(dimsOf(sq(0, 0, 3, 6)), { l: 6, b: 3 });
});

test("union: hus + sammenbygget del giver ét L-formet omrids", () => {
  const u = unionRings([sq(0, 0, 12, 8), sq(12, 0, 4, 5)]);
  const A = Math.abs(u.reduce((s, a, i) => { const b = u[(i + 1) % u.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0)) / 2;
  assert.ok(Math.abs(A - (96 + 20)) < 1.5, String(A)); assert.equal(u.length, 6);
});

test("automatisk valg: overlap og BBR-areal", async () => {
  const { iou, bbrHouseArea } = await import("../aerial.js").catch(() => ({}));
  if (!iou) return; // aerial.js kræver DOM-moduler i browseren
  assert.ok(Math.abs(iou(sq(0, 0, 10, 10), sq(5, 0, 10, 10)) - 1 / 3) < 0.03);
  assert.equal(bbrHouseArea({ bygninger: [{ anvendelse: "Garage", bebygget_m2: 40 }, { anvendelse: "Fritliggende enfamiliehus", bebygget_m2: 126 }] }), 126);
});
