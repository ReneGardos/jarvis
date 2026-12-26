import test from "node:test";
import assert from "node:assert/strict";
import { halton, lysproeve } from "../cad-skarp.js";
import { bede } from "../cad-have.js";

test("sol og himmel vejer hver især 1 i det færdige billede", () => {
  const N = 72; let sol = 0, himmel = 0; for (let i = 0; i < N; i++) { const p = lysproeve(i); if (p.sol) sol += p.vaegt; else himmel += p.vaegt; }
  assert.ok(Math.abs(sol / N - 1) < 1e-9); assert.ok(Math.abs(himmel / N - 1) < 1e-9);
});
test("himmellyset kommer altid ovenfra og jævnt fra alle sider", () => {
  let x = 0, z = 0, n = 0; for (let i = 0; i < 300; i++) { const p = lysproeve(i); if (p.sol) { assert.ok(Math.hypot(p.x, p.y) <= 1); continue; } assert.ok(p.d[1] > 0); assert.ok(Math.abs(Math.hypot(...p.d) - 1) < 1e-9); x += p.d[0]; z += p.d[2]; n++; }
  assert.ok(Math.abs(x / n) < 0.05 && Math.abs(z / n) < 0.05); assert.equal(halton(1, 2), 0.5);
});
test("bede ligger ikke foran døre, men gerne under vinduer", () => {
  const w = { x1: 0, y1: 0, x2: 10000, y2: 0, ud: [0, -1], t: 400, aabn: [{ pos: 5000, width: 1000, type: "door" }, { pos: 2000, width: 1200, sill: 900, type: "window" }] };
  const r = bede([w]); assert.equal(r.length, 2); assert.ok(r[0].x2 <= 4000 && r[1].x1 >= 6000); assert.equal(bede([{ ...w, x2: 1000, aabn: [] }]).length, 0);
});
