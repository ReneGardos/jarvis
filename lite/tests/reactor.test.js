import { test } from "node:test";
import assert from "node:assert/strict";
import { reactorStyle, orbitPoint, REACTOR_STYLE } from "../reactor.js";
import { lookOf, THEMES } from "../look.js";

test("Reaktor-temaet kan vælges", () => {
  assert.ok(THEMES.reactor);
  assert.equal(lookOf({ theme: "reactor" }).theme, "reactor");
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
