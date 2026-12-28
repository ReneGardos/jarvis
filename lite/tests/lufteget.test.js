import test from "node:test";
import assert from "node:assert/strict";
import { flytEget, laegMidt, zoomEget } from "../luft-eget.js";

test("eget luftfoto: lægges midt i billedet, flyttes, og punktet mellem fingrene bliver stående", () => {
  const o = laegMidt(1000, 500, [400, 300], 600); assert.deepEqual([o.x, o.y, o.k], [100, 150, 0.6]);
  assert.deepEqual([flytEget(o, 10, -5).x, flytEget(o, 10, -5).y], [110, 145]);
  const p = [250, 220], z = zoomEget(o, 1.5, p, 1152), paa = (q) => [(p[0] - q.x) / q.k, (p[1] - q.y) / q.k];
  assert.ok(Math.abs(z.k - 0.9) < 1e-9); paa(o).forEach((v, i) => assert.ok(Math.abs(v - paa(z)[i]) < 1e-9));
  assert.ok(zoomEget(o, 1e-9, p, 1152).k > 0.04);
});
