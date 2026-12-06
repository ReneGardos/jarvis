import { test } from "node:test";
import assert from "node:assert/strict";
import { reactorStyle, orbitPoint, REACTOR_STYLE } from "../reactor.js";
import { lookOf, THEMES } from "../look.js";

test("4 nye temaer, og de gamle flyttes med", () => {
  assert.deepEqual(Object.keys(THEMES), ["azur", "guld", "arktis", "nova"]);
  for (const k of Object.keys(THEMES)) assert.equal(lookOf({ theme: k }).theme, k);
  assert.equal(lookOf({ theme: "reactor" }).theme, "azur");
  assert.equal(lookOf({ theme: "nexus" }).theme, "azur");
  assert.equal(lookOf({ theme: "precision" }).theme, "arktis");
  assert.equal(lookOf({ theme: "gold" }).theme, "guld");
});

test("tilstande giver energi, ukendte falder tilbage til idle", () => {
  assert.equal(reactorStyle("thinking"), REACTOR_STYLE.thinking);
  assert.equal(reactorStyle("busy"), REACTOR_STYLE.thinking);
  assert.equal(reactorStyle("nope"), REACTOR_STYLE.idle);
  assert.ok(REACTOR_STYLE.thinking.energy > REACTOR_STYLE.idle.energy);
});

test("ringpunkter ligger på ringen og har dybde", () => {
  const [x, y, z] = orbitPoint(0, 100, 1, 0);
  assert.ok(Math.abs(x - 100) < 1e-9 && Math.abs(y) < 1e-9 && z === 0);
  const back = orbitPoint(Math.PI / 2, 100, 0.5, 0), front = orbitPoint(-Math.PI / 2, 100, 0.5, 0);
  assert.ok(back[2] > 0 && front[2] < 0);
});

import { nodePos, hitNode, REACTOR_NODES } from "../reactor.js";
test("knuder fordeles på ringen og kan rammes forfra", () => {
  const pts = REACTOR_NODES.map((_, i) => nodePos(i, REACTOR_NODES.length, 100, 0));
  assert.equal(pts.length, REACTOR_NODES.length);
  const i = pts.findIndex((p) => p[2] < 0);
  assert.ok(i >= 0);
  assert.equal(hitNode(pts, pts[i][0] + 3, pts[i][1] - 3), i);
  assert.equal(hitNode(pts, 9999, 9999), -1);
  const back = pts.findIndex((p) => p[2] > 0);
  if (back >= 0) assert.notEqual(hitNode(pts, pts[back][0], pts[back][1], 1), back);
});
