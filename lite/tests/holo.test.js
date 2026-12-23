import { test } from "node:test";
import assert from "node:assert/strict";
import { frontIndex, isFlickAway, matchCard, ringLayout, ringRadius, roomCommand, rotationFor } from "../holo-room.js";
import { gestureStep, handInfo } from "../holo-hands.js";
import { holoFacts, holoModel, openingFrames, phaseProgress, PHASES } from "../holo-cad.js";
import { demoHouse } from "../cad.js";

test("holo-rum: ringen fordeler kortene og finder det forreste", () => {
  const { step, angles } = ringLayout(8);
  assert.equal(angles.length, 8); assert.ok(step >= 24 && step <= 42);
  assert.deepEqual(ringLayout(1).angles, [0]); assert.deepEqual(ringLayout(0).angles, []);
  assert.ok(ringRadius(300, step) > 300);
  assert.equal(frontIndex(0, angles), 0);
  assert.equal(frontIndex(-angles[3], angles), 3);
  assert.equal(frontIndex(rotationFor(5, angles, 720), angles), 5);
  assert.ok(Math.abs(rotationFor(5, angles, 720) - 720) <= 360);
});

test("holo-rum: swipe op = kast væk, men ikke langsomme eller vandrette træk", () => {
  assert.equal(isFlickAway(10, -160, 220), true);
  assert.equal(isFlickAway(10, -160, 900), false);
  assert.equal(isFlickAway(200, -90, 200), false);
  assert.equal(isFlickAway(0, 120, 200), false);
});

test("holo-rum: kommandoer med stemme eller tekst", () => {
  assert.deepEqual(roomCommand("vis fakturaer"), { action: "focus", subject: "fakturaer" });
  assert.deepEqual(roomCommand("Find mine nyheder"), { action: "focus", subject: "nyheder" });
  assert.equal(roomCommand("fjern vejret").action, "remove");
  assert.equal(roomCommand("kast elpris væk").subject, "elpris");
  assert.equal(roomCommand("læg bitcoin på forsiden").action, "add");
  assert.equal(roomCommand("vis huset i 3D").action, "hologram");
  assert.equal(roomCommand("næste").action, "next");
  assert.equal(roomCommand("luk").action, "close");
  assert.deepEqual(roomCommand("hvor mange kunder har jeg?"), { action: "chat", text: "hvor mange kunder har jeg" });
  const cards = [{ title: "I dag" }, { title: "Fakturaer" }, { title: "Vejr · Aarhus" }, { title: "Mine nyheder" }];
  assert.equal(matchCard("fakturaerne", cards), 1);
  assert.equal(matchCard("vejret", cards), 2);
  assert.equal(matchCard("nyheder", cards), 3);
  assert.equal(matchCard("rumskib", cards), -1);
});

// kunstig hånd: håndled (0), langfinger-rod (9), tommel- og fingerspidser
function hand({ x = 0.5, y = 0.5, pinch = false, open = false } = {}) {
  const lm = Array.from({ length: 21 }, () => ({ x, y }));
  lm[0] = { x, y: y + 0.1 }; lm[9] = { x, y };               // størrelse 0.1
  const reach = open ? 0.2 : 0.08;
  for (const i of [8, 12, 16, 20]) lm[i] = { x: x + (i - 14) * 0.01, y: y + 0.1 - reach };
  lm[4] = pinch ? { x: lm[8].x + 0.01, y: lm[8].y } : { x: x - 0.16, y: y + 0.02 };
  return lm;
}

test("hænder: knib, åben hånd og størrelse genkendes", () => {
  assert.equal(handInfo(hand({ pinch: true })).pinch, true);
  assert.equal(handInfo(hand({ open: true })).open, true);
  assert.equal(handInfo(hand()).pinch, false);
});

test("hænder: knib + flyt drejer, kort knib vælger, to hænder zoomer, åben hånd op kaster væk", () => {
  let st = {}, ev = [];
  const run = (hands, t) => { const o = gestureStep(st, hands, t); st = o.st; ev.push(...o.events); };
  run([hand({ pinch: true, x: 0.5 })], 0); run([hand({ pinch: true, x: 0.42 })], 50); run([hand({ pinch: true, x: 0.34 })], 100); run([], 160);
  assert.ok(ev.some((e) => e.type === "rotate" && e.dx > 0), "hånd mod venstre i billedet = drej (spejlvendt)");
  assert.equal(ev.at(-1).type, "release");
  ev = []; st = {};
  run([hand({ pinch: true })], 0); run([hand({ pinch: true })], 60); run([], 150);
  assert.deepEqual(ev.map((e) => e.type), ["select"]);
  ev = []; st = {};
  run([hand({ pinch: true, x: 0.3 }), hand({ pinch: true, x: 0.7 })], 0); run([hand({ pinch: true, x: 0.2 }), hand({ pinch: true, x: 0.8 })], 50);
  assert.ok(ev.some((e) => e.type === "zoom" && e.d > 0));
  ev = []; st = {};
  run([hand({ open: true, y: 0.7 })], 0); run([hand({ open: true, y: 0.55 })], 120); run([hand({ open: true, y: 0.4 })], 240);
  assert.ok(ev.some((e) => e.type === "flick")); const n = ev.length;
  run([hand({ open: true, y: 0.1 })], 300);
  assert.equal(ev.filter((e) => e.type === "flick").length, 1, "kun ét kast ad gangen");
  assert.ok(ev.length >= n);
});

test("hologram: faser, rammer om åbninger og fakta", () => {
  assert.deepEqual(PHASES.map((p) => p[0]), ["slab", "ext", "int", "roof", "inv"]);   // gulv → ydervægge → indervægge → tag → inventar
  assert.deepEqual(phaseProgress(0), [0, 0, 0, 0, 0]);
  assert.deepEqual(phaseProgress(1.5), [1, 0.5, 0, 0, 0]);
  assert.deepEqual(phaseProgress(PHASES.length), [1, 1, 1, 1, 1]);
  const m = demoHouse();
  const fr = openingFrames(m);
  const n = m.walls.reduce((a, w) => a + (w.openings || []).length, 0);
  assert.equal(fr.length, n * 2); assert.equal(fr[0].pts.length, 4);
  const f = holoFacts(m);
  assert.ok(f.w > 0 && f.d > 0 && f.area > 0); assert.equal(f.openings, n);
  assert.equal(holoModel({}).demo, true);
  assert.equal(holoModel({ settings: { cadModel: m } }).demo, false);
});
