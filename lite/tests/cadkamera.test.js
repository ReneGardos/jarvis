import test from "node:test";
import assert from "node:assert/strict";
import { EL_MAX, akser, drej, flyt, hold, kameraSted, paaBillede, vinkel, zoom } from "../cad-kamera.js";

const fov = (38 * Math.PI) / 180, S = { az: 0.9, el: 0.6, dist: 20000, tx: 5000, ty: 2000, tz: -3000 }, P = [7200, 900, -1500], naer = (a, b, e = 1e-6, t = "") => assert.ok(Math.abs(a - b) < e, `${t} ${a} ≠ ${b}`), samme = (a, b, e = 1e-6) => a.forEach((v, i) => naer(v, b[i], e));
test("akserne er vinkelrette, og op peger opad", () => { for (const [a, e] of [[0, 0.1], [2.1, 0.7], [-1, 1.5]]) { const A = akser(a, e), p = (x, y) => x[0] * y[0] + x[1] * y[1] + x[2] * y[2]; naer(p(A.bag, A.hoejre), 0); naer(p(A.bag, A.op), 0); naer(p(A.op, A.op), 1); assert.ok(A.op[1] > 0); } });
test("drejning om et punkt holder punktet på samme sted på skærmen", () => { const a = paaBillede(S, P, fov), t = drej(S, 0.7, -0.25, P); samme(paaBillede(t, P, fov), a, 1e-4); assert.notEqual(t.tx, S.tx); assert.equal(drej(S, 0, 9).el, EL_MAX); assert.equal(drej(S, 1, 0).tx, S.tx); });
test("zoom ind mod et punkt holder punktet under fingrene", () => { const [x, y, d] = paaBillede(S, P, fov), t = zoom(S, 0.5, P), [x2, y2, d2] = paaBillede(t, P, fov); naer(x, x2); naer(y, y2); naer(d2, d / 2, 1e-6); assert.equal(zoom(S, 0.0001, P, 1200).dist, 1200); });
test("flytning sidelæns følger fingeren præcist, og op og ned går den rigtige vej", () => {
  const h = 800, a = paaBillede(S, P, fov), mm = (2 * Math.tan(fov / 2) * a[2]) / h, t = paaBillede(flyt(S, 40, 0, mm, true), P, fov); naer((t[0] - a[0]) * h / 2, 40, 1e-6); naer(t[1], a[1]);
  for (const jord of [true, false]) assert.ok(paaBillede(flyt(S, 0, 30, mm, jord), P, fov)[1] < a[1], "fingeren ned: huset ned"); naer(flyt(S, 0, 30, mm, true).ty, S.ty);
});
test("huset bliver i nærheden, og kameraet kommer aldrig under jorden", () => { const g = { x0: -1000, x1: 1000, z0: -1000, z1: 1000, hoej: 5000 }, t = hold({ ...S, tx: 9e5, ty: -9e5, el: 0.03, dist: 3000 }, g); assert.equal(t.tx, 1000); assert.ok(kameraSted(t)[1] >= 249); });
test("vinkler går den korte vej", () => { naer(vinkel(3.1, -3.1), 6.2 - 2 * Math.PI); });
