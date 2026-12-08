import test from "node:test";
import assert from "node:assert/strict";

test("måling: vinkelret snap, sider, areal og længde × bredde", async () => {
  const { snapPoint, measureStats } = await import("../measure-ui.js");
  const p = snapPoint([0, 0], [100, 7], 0); assert.ok(Math.abs(p[1]) < 1e-9 && Math.abs(p[0] - Math.hypot(100, 7)) < 1e-9);
  const q = snapPoint([100, 0], [104, 80], 0); assert.ok(Math.abs(q[0] - 100) < 1e-9);
  assert.deepEqual(snapPoint([0, 0], [100, 40], 0), [100, 40]);
  const st = measureStats([[0, 0], [140, 0], [140, 90], [0, 90]], 0.1);
  assert.deepEqual(st.sides.map((v) => Math.round(v * 10) / 10), [14, 9, 14, 9]);
  assert.ok(Math.abs(st.area - 126) < 1e-6 && Math.abs(st.perim - 46) < 1e-6);
  assert.ok(Math.abs(st.lb.l - 14) < 1e-6 && Math.abs(st.lb.b - 9) < 1e-6);
  assert.equal(measureStats([[0, 0], [10, 0]], 1, false).sides.length, 1);
});
