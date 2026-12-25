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
  assert.equal(p[0].sammenbygget, true); assert.equal(p[0].type, "Udhus/skur", "huset er 126 m² i BBR uden den – så er den et skur");
  // mangler huset netop det areal i forhold til BBR, er den en del af huset
  const d2 = { ...d, bygninger: [{ anvendelse: "Fritliggende enfamiliehus", bolig_m2: 138, bebygget_m2: 138 }] };
  assert.equal(classifyParts(d2)[0].type, "Del af huset");
  // uden nogen oplysning om husets areal: skur, ikke bolig
  assert.equal(classifyParts({ ...d, bygninger: [] })[0].type, "Udhus/skur");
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

test("skure i husets omrids skilles fra, når husets areal er kendt", async () => {
  const { splitWings } = await import("../aerial-measure.js"); const { houseFromDossier } = await import("../ejendom.js");
  // hus 9 × 11 m (99 m²) med et langt skur (10,5 × 4,7) mod øst og et lille skur (5,9 × 2,4) mod nord – tegnet som ét omrids på kortet
  const ring = [[0, 0], [9, 0], [9, 5], [19.5, 5], [19.5, 9.7], [9, 9.7], [9, 11], [12.9, 11], [12.9, 13.4], [7, 13.4], [7, 11], [0, 11]].map(([x, y]) => [527000 + x, 6254000 + y]);
  const a = (p) => Math.abs(p.reduce((s, q, i) => { const b = p[(i + 1) % p.length]; return s + q[0] * b[1] - b[0] * q[1]; }, 0)) / 2;
  const sp = splitWings(ring, 99);
  assert.equal(sp.skure.length, 2); assert.ok(Math.abs(a(sp.ring) - 99) < 6, "huset er " + a(sp.ring).toFixed(1));
  assert.deepEqual(sp.skure.map((u) => u.areal).sort((x, y) => x - y), [14, 49]);
  assert.equal(splitWings(ring, 160).skure.length, 0, "passer arealet, røres omridset ikke"); assert.equal(splitWings(ring, 0).skure.length, 0);
  const d = { adresse: { adresse: "Testvej 1" }, bygninger: [{ anvendelse: "Fritliggende enfamiliehus", bolig_m2: 99, bebygget_m2: 99, etager: 1, opfoert: 1965 }], fodaftryk: { hus: { ring }, udhuse: [] } };
  const { model, notes } = houseFromDossier(d), m = model || houseFromDossier(d).m;
  const b = m.walls.filter((w) => w.type !== "int").flatMap((w) => [[w.x1, w.y1], [w.x2, w.y2]]), bw = Math.max(...b.map((p) => p[0])) - Math.min(...b.map((p) => p[0]));
  assert.ok(bw < 10000, "huset er ikke 19,5 m bredt længere: " + bw); assert.equal(m.site.udhuse.length, 2);
  assert.ok((notes || []).some((t) => /udhus og ikke som en del af boligen/.test(t)));
  assert.ok(houseFromDossier({ ...d, husHelt: true }).model.site.udhuse.length === 0);
  // uden kendt areal: ingenting skilles fra af sig selv, men fløjene vises, og brugerens valg gælder
  const d0 = { ...d, bygninger: [] }, h0 = houseFromDossier(d0);
  assert.equal(h0.model.site.udhuse.length, 0); assert.equal(h0.model.site.floeje.length, 2); assert.ok(h0.notes.some((t) => /fløje/.test(t)));
  const oest = h0.model.site.floeje.find((w) => w.retning === "øst"); assert.ok(oest && Math.abs(oest.areal - 49) < 3);
  const h1 = houseFromDossier({ ...d0, floeje: { [oest.i]: "skur" } }); assert.equal(h1.model.site.udhuse.length, 1); assert.ok(Math.abs(h1.model.site.udhuse[0].areal - 49) < 3);
  // og omvendt: brugeren kan holde en fløj i huset, selv om arealet siger noget andet
  const h2 = houseFromDossier({ ...d, floeje: { [oest.i]: "hus" } }); assert.ok(!h2.model.site.udhuse.some((u) => Math.abs(u.areal - 49) < 3));
});
