// Overflader med dybde, nye former og fingerformning: lukkede net, rigtige mål og intet, der falder af.
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkForm, cleanForm, meshForm } from "../form3d.js";
import { FLADER, fladeNavn } from "../form3d-flade.js";
import * as C from "../print3d-core.js";
import { describeForm, formPrompt, scaleForm } from "../form3d-ord.js";

const nær = (a, b, e) => assert.ok(Math.abs(a - b) <= e, `${a} ≠ ${b}`), M = (parts, res = 90, o = {}) => meshForm({ parts: cleanForm(parts) }, { res, ...o });
test("alle overflader er lukkede, stikker højst dybden ud og ændrer formen", () => {
  for (const f of FLADER) { const o = { overflade: f, dybde: 1, moenster: 7 }, m = checkForm(M([{ type: "cyl", r: 12, h: 30, at: [0, 0, 15], ...o }, { type: "box", size: [20, 14, 20], at: [14, 0, 10], ...o }], 110)); assert.equal(m.open, 0, f); assert.equal(m.pieces, 1, f); nær(m.size[0], 36.9, 1.3); assert.ok(m.size[2] >= 29.5 && m.size[2] <= 32.3, f + m.size[2]); }
  const a = checkForm(M([{ type: "ball", r: 15, at: [0, 0, 15] }])).cm3, b = checkForm(M([{ type: "ball", r: 15, at: [0, 0, 15], overflade: "prikker", dybde: 1.5, moenster: 6 }], 120)).cm3; assert.ok(b > a * 1.02 && b < a * 1.3, `${a} ${b}`);
  assert.equal(fladeNavn("Brick"), "mursten"); assert.equal(fladeNavn("noget andet"), ""); assert.equal(cleanForm([{ type: "box", overflade: "x" }])[0].overflade, undefined); assert.equal(cleanForm([{ type: "box", overflade: "skæl", cut: true }])[0].overflade, undefined);
});
test("æg, tilspidsning, rækker og skiftende tykkelse", () => {
  const top = (m) => { let w = 0, z = m.size[2]; for (let i = 0; i < m.pos.length; i += 3) if (m.pos[i + 2] > z - 1) w = Math.max(w, Math.abs(m.pos[i])); return w; };
  nær(top(M([{ type: "box", size: [40, 40, 30], taper: 0.5 }])), 10, 0.7); nær(top(M([{ type: "plate", points: [[-20, -20], [20, -20], [20, 20], [-20, 20]], h: 30, taper: 0.5 }])), 10, 0.9);
  const r = checkForm(M([{ type: "ball", r: 3, at: [0, 0, 3], row: [4, 10, 0, 0] }])); assert.equal(r.pieces, 4); nær(r.size[0], 36, 0.3); const t = checkForm(M([{ type: "tube", points: [[0, 0, 0], [0, 0, 20], [0, 0, 40]], radii: [8, 3, 8] }])); nær(t.size[0], 16, 0.4); assert.ok(t.cm3 < 6.5); assert.equal(checkForm(M([{ type: "ball", size: [30, 30, 50], egg: 0.6 }])).open, 0);
  const s = scaleForm({ parts: cleanForm([{ type: "ball", r: 3, row: [4, 10, 0, 0], overflade: "skæl", dybde: 1, moenster: 5 }]) }, 2).parts[0]; assert.deepEqual([s.row, s.dybde, s.moenster], [[4, 20, 0, 0], 2, 10]);
});
test("skygge i krogene: mørkere i en fure end på en fri flade", () => {
  const m = M([{ type: "box", size: [40, 40, 10], at: [0, 0, 5] }, { type: "box", size: [4, 60, 5], at: [0, 0, 10], cut: true }], 100, { ao: true }); let fri = 1, fure = 1; for (let i = 0; i < m.pos.length / 3; i++) { const [x, , z] = m.pos.slice(i * 3, i * 3 + 3); if (z > 9.9 && Math.abs(x) > 12 && Math.abs(x) < 16 && Math.abs(m.pos[i * 3 + 1]) < 10) fri = Math.min(fri, m.skygge[i]); if (z > 7.35 && z < 8 && Math.abs(x) > 1.4 && Math.abs(x) < 2.2 && Math.abs(m.pos[i * 3 + 1]) < 10) fure = Math.min(fure, m.skygge[i]); } assert.ok(fri > 0.9 && fure < 0.88, `${fri} ${fure}`);
});
test("fingerformning lander det rigtige sted, også når modellen er vendt og skaleret", () => {
  const s = { parts: cleanForm([{ type: "box", name: "k", size: [40, 30, 20], at: [5, 0, 10] }]), turn: [90, 0, 0], s: [2, 2, 2] }, m = meshForm(s, { res: 80 }), z = m.size[2], q = C.stroeg(s, m.shift, [[0, 0, z], [10, 0, z]], { r: 5, farve: "#ff0000" }), n = checkForm(meshForm({ ...s, parts: [...s.parts, q] }, { res: 90 })); nær(n.size[2], z + 5, 0.8); assert.equal(n.pieces, 1); assert.equal(n.open, 0);
  const g = C.stroeg(s, m.shift, [[0, 0, z]], { r: 5, grav: true }); assert.ok(g.cut); assert.ok(checkForm(meshForm({ ...s, parts: [...s.parts, g] }, { res: 90 })).cm3 < checkForm(m).cm3); assert.equal(C.stroeg(s, m.shift, [], {}), null);
});
test("overflader med ord og detaljer område for område", () => {
  const s = { navn: "Drage", parts: cleanForm([{ name: "krop", type: "ball", size: [40, 40, 40], at: [0, 0, 20] }, { name: "hoved", type: "ball", size: [20, 20, 20], at: [0, 0, 48] }, { name: "øje", type: "ball", size: [4, 4, 4], at: [5, -9, 50] }]) };
  assert.deepEqual(C.lavOverflade(s, "giv kroppen skæl").spec.parts.map((p) => p.overflade), ["skæl", undefined, undefined]); assert.equal(C.lavOverflade(s, "sæt en sten på"), null); assert.equal(C.lavOverflade(s, "gør den rød"), null); assert.equal(C.lavOverflade(C.lavOverflade(s, "giv den pels").spec, "glat overflade").spec.parts[0].overflade, undefined);
  assert.ok(C.merDetalje("Gør den mere detaljeret")); assert.ok(!C.merDetalje("gør den større")); const o = C.omgange(s); assert.equal(o.at(-1).navn, "overfladerne"); assert.ok(o[0].ids.includes(1) && !o[0].ids.includes(0));
  const a = checkForm(M(s.parts)); assert.ok(C.holder(a, a, 3, 5)); assert.ok(!C.holder(a, { ...a, pieces: 2 }, 3, 5)); assert.ok(!C.holder(a, a, 10, 3)); assert.ok(!C.holder(a, { ...a, size: a.size.map((v) => v * 2) }, 3, 5));
});
test("store modeller kan stadig være i beskeden til AI'en, med de rigtige numre", () => {
  const s = { navn: "Stor", parts: cleanForm(Array.from({ length: 200 }, (_, i) => ({ name: i === 150 ? "næse" : "sten", type: "box", size: [3, 4, 5], at: [i, 2, 3], color: "#aabbcc" }))) }; assert.equal(s.parts.length, 200); const t = describeForm(s, [150]); assert.match(t, /^150\. næse/); assert.match(t, /sten: 0,1,2/); assert.ok(describeForm(s).length < 5300); assert.ok(JSON.stringify(formPrompt(s, "gør næsen rød", { kun: [150] })).length < 9000);
});
