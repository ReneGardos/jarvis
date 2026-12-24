// Fotorealistiske billeder: scenen til Blender har husets mål, og kameraerne ser det, de skal. (Selve Blender køres i tests/foto_blender.py)
import { test } from "node:test";
import assert from "node:assert/strict";
import { husFraTekst } from "../arkitekt-ord.js";
import { applyOps } from "../cad-ops.js";
import { bounds, demoHouse } from "../cad.js";
import { outerBox } from "../cad-plan.js";
import { BILLEDER, forenet, fotoScene, fotoScript } from "../foto-blender.js";

const m = applyOps(husFraTekst("Tegn et hus på 160 m² med tre værelser, to bade og garage").m, [{ op: "indret" }]).m, alle = Object.keys(BILLEDER);
const akse = (d, i) => d.v.filter((_, k) => k % 3 === i), near = (a, b, t) => assert.ok(Math.abs(a - b) <= t, `${a} ≠ ${b}`);

test("scenen har husets rigtige mål i meter, og alle flader peger på punkter, der findes", async () => {
  const S = await fotoScene(m, { billeder: alle }), o = outerBox(m), f = S.dele.find((d) => d.mat === "facade"); near(Math.max(...akse(f, 0)) - Math.min(...akse(f, 0)), o.w / 1000, 0.01); near(Math.max(...akse(f, 1)) - Math.min(...akse(f, 1)), o.d / 1000, 0.01);
  for (const d of S.dele) { assert.ok(S.mat[d.mat], d.mat); assert.ok(d.v.every(Number.isFinite), d.mat); assert.ok(d.f.every((q) => q.length > 2 && q.every((i) => i >= 0 && i < d.v.length / 3)), d.mat); }
  for (const k of ["glas", "karm", "port", "tag", "sokkel", "loft"]) assert.ok(S.dele.some((d) => d.mat === k), k);
});
test("alle otte billeder: hele huset er med udenfor, og kameraet står inde i rummet indenfor", async () => {
  const S = await fotoScene(m, { billeder: alle }), b = bounds(m); assert.deepEqual(S.kameraer.map((k) => k.navn), alle);
  for (const k of S.kameraer) if (k.ude) {
    const r = k.maal.map((v, i) => v - k.pos[i]); if (k.pos[2] < 3) r[2] = 0; const L = Math.hypot(...r), n = r.map((v) => v / L), h = [n[1], -n[0], 0], hl = Math.hypot(...h);
    for (const x of [S.hus.x0, S.hus.x1]) for (const y of [S.hus.y0, S.hus.y1]) for (const z of [0, S.hus.z1]) { const p = [x - k.pos[0], y - k.pos[1], z - k.pos[2]], d = p[0] * n[0] + p[1] * n[1] + p[2] * n[2]; assert.ok(d > 0 && Math.abs((p[0] * h[0] + p[1] * h[1]) / hl) / d <= 18 / k.linse + 0.01, `${k.navn}: huset er skåret af`); }
  } else assert.ok(k.pos[0] * 1000 > b.minX && k.pos[0] * 1000 < b.maxX && k.pos[1] * 1000 > b.minY && k.pos[1] * 1000 < b.maxY, k.navn);
});
test("belægning: overlappende felter samles uden overlap og med samme areal", () => {
  const F = forenet([[0, 0, 10, 10], [5, 5, 15, 15]]), A = F.reduce((s, r) => s + (r[2] - r[0]) * (r[3] - r[1]), 0); assert.equal(A, 175);
  for (const a of F) for (const b of F) if (a !== b) assert.ok(a[2] <= b[0] || b[2] <= a[0] || a[3] <= b[1] || b[3] <= a[1]);
});
test("scriptet: navn med anførselstegn og æøå kan ikke bryde ud af filen, og manglende rum siges", async () => {
  const r = await fotoScript(demoHouse(), { navn: `Ærø "); import os #'''`, billeder: ["gade", "sovevaer", "bad"], kvalitet: "hurtig" }); assert.ok(!/__SCENE__|__VALG__/.test(r.py)); const l = r.py.split("\n").find((x) => x.startsWith("V = ")); assert.match(l, /^V = json\.loads\("(?:[^"\\]|\\.)*"\)$/); assert.equal(r.billeder.length + r.mangler.length, 3);
  await assert.rejects(fotoScript({ walls: [] }), /ingen tegning/);
});
