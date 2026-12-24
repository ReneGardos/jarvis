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

// ---------------- Strålemotoren på telefonen ----------------
import { bygBVH, have, lysTil, matTal } from "../foto-gpu.js";
import { maalTil, STR } from "../foto-vis.js";
test("søgetræet finder de samme træf som at prøve alle trekanter", async () => {
  const S = await fotoScene(m, { billeder: ["gade"] }), navne = Object.keys(S.mat), B = bygBVH(S.dele, (n) => navne.indexOf(n)), n = B.n; assert.equal(n, S.dele.reduce((s, d) => s + d.f.reduce((q, f) => q + f.length - 2, 0), 0));
  const sub = (a, b) => a.map((v, i) => v - b[i]), X = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], D = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const tri = (i, o, d) => { const q = B.tri.subarray(i * 12, i * 12 + 12), v0 = [q[0], q[1], q[2]], e1 = [q[4], q[5], q[6]], e2 = [q[8], q[9], q[10]], p = X(d, e2), dt = D(e1, p); if (Math.abs(dt) < 1e-12) return Infinity; const s = sub(o, v0), u = D(s, p) / dt, r = X(s, e1), v = D(d, r) / dt, t = D(e2, r) / dt; return u >= 0 && v >= 0 && u + v <= 1 && t > 1e-4 ? t : Infinity; };
  const trae = (o, d) => { let t = Infinity; const st = [0]; while (st.length) { const k = st.pop() * 8, N = B.node; let a = 0, b = t; for (let i = 0; i < 3; i++) { const x = (N[k + i] - o[i]) / d[i], y = (N[k + 4 + i] - o[i]) / d[i]; a = Math.max(a, Math.min(x, y)); b = Math.min(b, Math.max(x, y)); } if (a > b + 1e-6) continue; if (N[k + 3] < 0) for (let i = 0; i < N[k + 7]; i++) t = Math.min(t, tri(-N[k + 3] - 1 + i, o, d)); else st.push(N[k + 3], N[k + 7]); } return t; };
  let r = 5; const R = () => ((r = (r * 16807) % 2147483647) / 2147483647) * 2 - 1; let traf = 0; for (let i = 0; i < 150; i++) { const o = [10 + R() * 9, 4.5 + R() * 4, 1.2 + R()], d = [R(), R(), R() * 0.6]; let a = Infinity; for (let k = 0; k < n; k++) a = Math.min(a, tri(k, o, d)); const b = trae(o, d); if (a < Infinity) traf++; assert.ok(a === b || Math.abs(a - b) < 1e-5, `${a} ≠ ${b}`); } assert.ok(traf > 100);
});
test("have, lys og materialer: ingen strå på belægningen, solen står aldrig i nord midt på dagen, alle materialer kendes", async () => {
  const S = await fotoScene(m, { billeder: alle }), k = S.kameraer[0], g = have(S, k).find((d) => d.mat === "straa"); for (let i = 0; i < g.v.length; i += 9) { const x = (g.v[i] + g.v[i + 3]) / 2, y = (g.v[i + 1] + g.v[i + 4]) / 2; assert.ok(!S.haard.some((q) => x > q[0] && x < q[2] && y > q[1] && y < q[3])); }
  for (const c of S.kameraer) if (c.lys === "dag") { const l = lysTil(S, c); assert.ok(l.sD[1] < 0.35 && Math.abs(Math.hypot(...l.sD) - 1) < 1e-6, c.navn); } for (const [n, d] of Object.entries(S.mat)) assert.ok(Object.values(matTal(n, d)).flat().every(Number.isFinite), n);
  assert.ok(S.portaler.length >= 5); const b = bounds(m), mid = [(b.minX + b.maxX) / 2000, (b.minY + b.maxY) / 2000]; for (const p of S.portaler) { const nv = [p.u[1] * p.v[2], -p.u[0] * p.v[2]], hv = Math.abs(nv[0]) > Math.abs(nv[1]) ? 0 : 1; if (Math.abs(p.o[hv] - mid[hv]) > 3) assert.ok(nv[hv] * (mid[hv] - p.o[hv]) > 0, "vinduets lys skal gå indad"); }
});
test("din egen vinkel får skærmens facon og samme antal billedpunkter", async () => {
  const S = await fotoScene(m, { billeder: [], egen: { pos: [5, -12, 1.7], maal: [8, 4, 1.5], linse: 40, asp: 0.6, ude: true } }); assert.equal(S.kameraer.length, 1); assert.equal(S.kameraer[0].titel, "Din vinkel"); const M = maalTil(S.kameraer[0], STR.god); assert.ok(M.h > M.w); assert.ok(Math.abs((M.w * M.h) / (STR.god.w * STR.god.h) - 1) < 0.03);
});
