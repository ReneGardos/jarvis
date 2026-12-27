import test from "node:test";
import assert from "node:assert/strict";
import { antalTuer, markKode, stenPladser, tuePladser } from "../natur.js";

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

test("tagsten: hver sten ligger på sin egen tagflade, rækkerne starter ved tagfoden, og antallet passer til arealet", () => {
  // Sadeltag 8 x 10 m, to flader på hver 10 x 4,62 m (30 grader)
  const h = 4000 * Math.tan(Math.PI / 6), T = [], q = (a, b, c, d) => T.push(...a, ...b, ...c, ...a, ...c, ...d);
  q([0, 0, 0], [10000, 0, 0], [10000, h, -4000], [0, h, -4000]); q([0, 0, -8000], [0, h, -4000], [10000, h, -4000], [10000, 0, -8000]);
  const P = stenPladser(T); assert.equal(P.length, 2); const n = P.reduce((s, p) => s + p.L.length, 0), areal = 2 * 10 * 4.62; assert.ok(Math.abs(n / (areal / (0.3 * 0.34)) - 1) < 0.12, `${n} sten`);
  for (const p of P) { assert.ok(p.n[1] > 0.8 && p.s[1] > 0); for (const [a, b] of p.L) { const y = p.s[1] * b + p.n[1] * p.D, x = p.u[0] * a + p.s[0] * b + p.n[0] * p.D; assert.ok(y > -60 && y < h); assert.ok(x > 0 && x < 10000); } }
  assert.equal(stenPladser([0, 0, 0, 9000, 0, 0, 9000, 0, 9000]).length, 0);   // et fladt tag får ingen
  assert.ok(stenPladser(T, { max: 100 }).reduce((s, p) => s + p.L.length, 0) <= 100);
});

test("tagsten skæres til i skotrender og ved skrå gavle, så hele taget er dækket", () => {
  // Et knækket tag: to flader mødes i en skrå skotrende
  const t = Math.tan(Math.PI / 6), z = (x, y) => Math.max(0, 0) + t * Math.min(4000, y), T = [];
  const A = [[0, 0], [4000, 0], [8000, 4000], [0, 4000]], P = A.map(([x, y]) => [x, z(x, y), -y]); T.push(...P[0], ...P[1], ...P[2], ...P[0], ...P[2], ...P[3]);
  const B = [[4000, 0], [4000, -4000], [8000, -4000], [8000, 4000]].map(([x, y]) => [x, t * (x - 4000), -y]); T.push(...B[0], ...B[1], ...B[2], ...B[0], ...B[2], ...B[3]);
  const R = stenPladser(T); assert.equal(R.length, 2);
  for (const r of R) { assert.ok(r.S.length > 5, "der skal være tilskårne sten"); assert.ok(r.Z.some((q) => q.f.some((f) => f.slags === 1)), "skotrenden findes"); assert.ok(r.Z.some((q) => q.f.some((f) => f.slags === 0)), "fladens egen diagonal er ikke en kant"); }
  const n = R.reduce((s, r) => s + r.L.length + r.S.length, 0), m2 = (6 * 4 + 6 * 4) / Math.cos(Math.PI / 6); assert.ok(n > (m2 / 0.102) * 0.95 && n < (m2 / 0.102) * 1.35, `${n} sten`);
});
