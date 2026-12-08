import test from "node:test";
import assert from "node:assert/strict";
import { truthOf, learn, calibration, scaleRing, crossCheck, PARAMS } from "../house-learn.js";

test("facit kræver dit omrids eller to enige kilder", () => {
  assert.equal(truthOf({ bbr: 126, kort: 170 }), null);
  assert.equal(Math.round(truthOf({ bbr: 126, kort: 130 }).m2), 128);
  assert.equal(truthOf({ manuel: 140, bbr: 126 }).kilde, "dit omrids");
});

test("Jarvis lærer korrektion og bedste indstilling", () => {
  let st = null;
  // luftfotoet måler konsekvent 10 % for stort (tagudhæng); "stram" rammer bedst
  for (let i = 0; i < 5; i++) { const t = 100 + i * 20; st = learn(st, { adr: "a" + i, truth: t, seg: t * 1.1, kort: t * 1.02, forsoeg: { std: t * 1.1, stram: t * 1.1 * 1.0, bred: t * 1.4, kant: t * 1.25 } }); }
  const c = calibration(st);
  assert.equal(c.n, 5); assert.ok(Math.abs(c.segScale - 1 / 1.1) < 0.01, String(c.segScale));
  assert.ok(c.fejl.luftfoto < 1 && c.fejl.raa > 9);
  assert.ok(["std", "stram"].includes(c.order[0])); assert.equal(c.order.at(-1), "bred");
  assert.equal(learn(st, { adr: "a0", truth: 50, seg: 50 }).samples.length, 5, "samme adresse erstattes");
  assert.equal(calibration(null).segScale, 1); assert.equal(calibration(null).order.length, PARAMS.length);
});

test("omrids skaleres om tyngdepunktet", () => {
  const r = scaleRing([[0, 0], [10, 0], [10, 10], [0, 10]], 0.81);
  assert.ok(Math.abs(r[1][0] - r[0][0] - 9) < 1e-9); assert.ok(Math.abs(r[0][0] - 0.5) < 1e-9);
});

test("krydstjek finder kilden der stikker ud", () => {
  const cc = crossCheck({ bebygget: { BBR: 126, Kortet: 176, Luftfotoet: 123 }, bolig: { BBR: 118, Salgsopstillingen: 118 }, vaerelser: { BBR: 4, Salgsopstillingen: 5 } });
  assert.deepEqual(cc.grupper[0].ude, ["Kortet"]); assert.ok(cc.grupper[1].enig); assert.equal(cc.tillid, 33);
  assert.match(cc.noter[0], /Kortet afviger/);
  assert.equal(crossCheck({ bebygget: { BBR: 126 } }).tillid, null);
});
