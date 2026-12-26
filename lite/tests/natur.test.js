import test from "node:test";
import assert from "node:assert/strict";
import { antalTuer, markKode, tuePladser } from "../natur.js";

test("græs: tuerne står inden for radius, aldrig hvor der ligger noget, og er tættest ved huset", () => {
  const L = tuePladser(6000, 12000, (x) => x > 2000 && x < 4000), P = []; for (let i = 0; i < L.length; i += 4) P.push(L.slice(i, i + 4));
  assert.ok(P.length > 3000); for (const [x, z, s] of P) { assert.ok(Math.hypot(x, z) < 12200); assert.ok(!(x > 2000 && x < 4000)); assert.ok(s > 0.3 && s <= 1); }
  const inde = P.filter(([x, z]) => Math.hypot(x, z) < 6000).length, ude = P.filter(([x, z]) => Math.hypot(x, z) > 11600).length; assert.ok(inde > ude * 3);
  assert.deepEqual(tuePladser(50, 9000), tuePladser(50, 9000));
});

test("græs: en telefon får færre strå end en computer", () => {
  assert.ok(antalTuer({ touch: true, kerner: 6, bredde: 390 }) < antalTuer({ touch: true, kerner: 8, bredde: 1100 })); assert.ok(antalTuer({ touch: true, kerner: 8, bredde: 1100 }) < antalTuer({})); assert.equal(antalTuer({ kerner: 2 }), 14000);
});

test("marker: koden har rigtige kommatal, så grafikkortet kan læse den", () => { const k = markKode(5000, -4000, 52000); assert.match(k, /vec2\(5000\.0, -4000\.0\)/); assert.match(k, /smoothstep\(52000\.0, 70200\.0/); assert.ok(!/NaN|undefined/.test(k)); });
