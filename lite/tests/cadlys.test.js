import test from "node:test";
import assert from "node:assert/strict";
import { himmelRetning, spredt } from "../cad-lys.js";

test("fint lys: himlens retninger peger opad, er enhedsvektorer og giver i alt styrken 1 på en vandret flade", () => {
  let lodret = 0; const n = 64, mod = [0, 0, 0, 0];
  for (let i = 0; i < n; i++) {
    const { d, k } = himmelRetning(i);
    assert.ok(Math.abs(Math.hypot(...d) - 1) < 1e-9); assert.ok(d[1] >= 0.22);
    lodret += d[1] * k; mod[(d[0] > 0 ? 1 : 0) + (d[2] > 0 ? 2 : 0)]++;
  }
  assert.ok(Math.abs(lodret / n - 1) < 1e-9);
  assert.ok(mod.every((x) => x > n / 8), "lyset skal komme fra alle sider: " + mod);
});

test("fint lys: forskydningen er jævnt spredt i 0–1", () => {
  const m = [0, 0]; for (let i = 0; i < 96; i++) { const p = spredt(i); p.forEach((v, a) => { assert.ok(v >= 0 && v < 1); m[a] += v / 96; }); }
  assert.ok(m.every((v) => Math.abs(v - 0.5) < 0.03), String(m));
});
