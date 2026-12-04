import { test } from "node:test";
import assert from "node:assert/strict";
import { COLS, clampSize, deviceOf, dragFree, dropIndex, freeFromRects, freeHeight, normalize, reorder, store, symmetric, toggleIn } from "../dash-layout.js";
import { orderAfterDrop } from "../dashboard.js";

const KEYS = ["today", "agents", "runs", "cw:a"];

test("skærmtyper og kolonner", () => {
  assert.equal(deviceOf(390), "mobile");
  assert.equal(deviceOf(820), "tablet");
  assert.equal(deviceOf(1440), "desktop");
  assert.deepEqual(COLS, { mobile: 1, tablet: 2, desktop: 3 });
  assert.equal(clampSize(3, 2), 2);
  assert.equal(clampSize(0, 3), 1);
});

test("opsætning: gammelt format migreres, ukendte kort fjernes, nye kommer til", () => {
  const l = normalize({ order: ["runs", "slettet"], hidden: ["agents", "slettet"] }, KEYS, "desktop");
  assert.deepEqual(l.order, ["runs", "today", "agents", "cw:a"]);
  assert.deepEqual(l.hidden, ["agents"]);
  assert.equal(l.mode, "grid");
  assert.deepEqual(normalize(null, KEYS, "mobile").order, KEYS);
});

test("hver skærmtype har sin egen opsætning", () => {
  let raw = store(null, "mobile", { ...normalize(null, KEYS, "mobile"), order: ["cw:a", "today", "agents", "runs"] });
  raw = store(raw, "desktop", { ...normalize(raw, KEYS, "desktop"), mode: "free", pos: { today: { x: 10, y: 40, w: 30 } } });
  assert.equal(normalize(raw, KEYS, "mobile").order[0], "cw:a");
  assert.equal(normalize(raw, KEYS, "mobile").mode, "grid");
  assert.equal(normalize(raw, KEYS, "desktop").mode, "free");
  assert.deepEqual(normalize(raw, KEYS, "tablet").order, KEYS);          // iPad urørt
  assert.equal(raw.v, 2);
});

test("flyt, skjul og fold", () => {
  assert.deepEqual(reorder(KEYS, "cw:a", 0), ["cw:a", "today", "agents", "runs"]);
  assert.deepEqual(reorder(KEYS, "today", 99), ["agents", "runs", "cw:a", "today"]);
  assert.deepEqual(toggleIn(["a"], "b"), ["a", "b"]);
  assert.deepEqual(toggleIn(["a", "b"], "a"), ["b"]);
  assert.equal(dropIndex(KEYS, "runs", true), 2);
  assert.equal(dropIndex(KEYS, "runs", false), 3);
  assert.deepEqual(orderAfterDrop(["runs", null, "today"], ["today", "agents", "runs"]), ["runs", "today", "agents"]);
});

test("fri placering: fra gitter, træk med net, og tilbage til symmetrisk", () => {
  const l = normalize(null, KEYS, "desktop");
  const free = freeFromRects(l, { today: { left: 0, top: 0, width: 400 }, agents: { left: 400, top: 0, width: 800 }, runs: { left: 0, top: 300, width: 400 } }, 1200);
  assert.equal(free.mode, "free");
  assert.deepEqual(free.pos.agents, { x: 33.33, y: 0, w: 66.67 });
  const p = dragFree({ x: 10, y: 10, w: 30 }, 5.3, 13);
  assert.deepEqual(p, { x: 15.5, y: 24, w: 30 });
  assert.equal(dragFree({ x: 60, y: 0, w: 50 }, 30, -50).x, 50);       // aldrig ud over kanten
  assert.equal(dragFree({ x: 0, y: 0, w: 50 }, 0, -50).y, 0);
  const sym = symmetric({ ...free, pos: { ...free.pos, runs: { x: 0, y: 0, w: 30 }, today: { x: 50, y: 500, w: 30 } } });
  assert.equal(sym.mode, "grid");
  assert.deepEqual(sym.order.slice(0, 3), ["runs", "agents", "today"]);
  assert.equal(freeHeight({ a: { y: 100 }, b: { y: 400 } }, { a: 50, b: 120 }, ["a", "b"]), 536);
});
