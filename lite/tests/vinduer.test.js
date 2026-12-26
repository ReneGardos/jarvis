// Facaden som en arkitekt: større vinduer i opholdsrum, vinduer på linje og over hinanden – uden at ramme vægge, døre eller møbler. Og detaljerne på fotobillederne.
import { test } from "node:test";
import assert from "node:assert/strict";
import { forstaa, husFraTekst, udfoer } from "../arkitekt-ord.js";
import { applyOps, namedRooms } from "../cad-ops.js";
import { bounds, demoHouse, estimate, stacked, validateModel, wallGeom } from "../cad.js";
import { komponer } from "../vinduer.js";
import { levelView } from "../levels.js";
import { fotoScene } from "../foto-blender.js";
import { bede, murstik, roer, tagdetaljer } from "../foto-detaljer.js";

const TEKST = ["Tegn et hus på 180 m² i to etager med fire værelser", "Tegn et nordisk hus på 170 m² i to etager med fire værelser", "Tegn et moderne hus på 170 m² med tre værelser og garage", "Tegn et hus på 180 m² i to etager med fire værelser og garage", "Tegn et hus på 120 m² med tre værelser"], HUSE = TEKST.map((t) => husFraTekst(t).m);
const planer = (m) => (m.levels?.[1]?.walls ? [0, 1] : [0]).map((k) => levelView(m, k));

test("vinduerne overlapper ikke, holder sig på muren og rammer ingen skillevæg", () => {
  for (const [i, m] of HUSE.entries()) { assert.deepEqual(validateModel(m).errors, [], TEKST[i]); for (const v of planer(m)) for (const w of v.walls.filter((q) => q.type !== "int" && !q.naht)) {
    const g = wallGeom(w), O = [...(w.openings || [])].sort((a, b) => a.pos - b.pos); O.forEach((o, k) => { assert.ok(o.pos - o.width / 2 > 0 && o.pos + o.width / 2 < g.len, TEKST[i]); assert.ok((o.sill || 0) + o.height <= (v.wallHeight || 2600) - 100); if (k) assert.ok(o.pos - o.width / 2 - O[k - 1].pos - O[k - 1].width / 2 > 90, `${TEKST[i]}: vinduer for tæt`); });
    for (const q of v.walls.filter((q) => q.type === "int")) for (const [x, y] of [[q.x1, q.y1], [q.x2, q.y2]]) { const u = (x - w.x1) * g.ux + (y - w.y1) * g.uy, d = Math.abs((x - w.x1) * g.nx + (y - w.y1) * g.ny); if (d < 200 && u > 0 && u < g.len) for (const o of O) if (o.type !== "door") assert.ok(Math.abs(u - o.pos) > o.width / 2, `${TEKST[i]}: skillevæg midt i et vindue`); } } }
});
test("stuen får et stort glasparti, og der er mindst lige så meget glas som før", () => {
  for (const [i, m] of HUSE.entries()) { const stor = m.walls.filter((w) => w.type !== "int").flatMap((w) => w.openings || []).filter((o) => o.type !== "door" && o.width >= 1800 && o.height >= 1600); assert.ok(stor.length >= 1, TEKST[i]); }
  const a = demoHouse(), r = komponer(a); assert.ok(r.antal > 0); assert.ok(estimate(r.m).windowArea > estimate(a).windowArea); assert.equal(r.m.walls.length, a.walls.length); assert.deepEqual(a, demoHouse(), "den oprindelige tegning ændres ikke"); assert.ok(komponer(r.m).antal <= r.antal);
});
test("vinduer flyttes ikke ind bag et højt møbel", () => {
  const m = applyOps(HUSE[4], [{ op: "indret" }]).m, r = komponer(m); for (const it of m.items.filter((q) => /hoejskab|koeleskab|garderobe|skab/.test(q.type))) for (const w of r.m.walls.filter((q) => q.type !== "int")) { const g = wallGeom(w), foer = m.walls.find((q) => q.x1 === w.x1 && q.y1 === w.y1 && q.x2 === w.x2 && q.y2 === w.y2), u = (it.x - w.x1) * g.ux + (it.y - w.y1) * g.uy, d = Math.abs((it.x - w.x1) * g.nx + (it.y - w.y1) * g.ny); if (d < 600) (w.openings || []).forEach((o) => { if (o.type !== "door" && Math.abs(o.pos - u) < o.width / 2) assert.ok(foer.openings.some((q) => Math.abs(q.pos - u) < q.width / 2), `${it.type} foran nyt vindue`); }); }
});
test("ord: gør facaden flottere (dansk), og et almindeligt facadeskift er uændret", () => {
  const m = demoHouse(); for (const t of ["Gør facaden flottere", "Lav vinduerne som en arkitekt", "Giv huset mere dagslys"]) assert.deepEqual(forstaa(t, m), [{ op: "facade_arkitekt" }], t); assert.equal(forstaa("Skift facaden til gul tegl", m)[0].op, "facade"); const r = udfoer(m, [{ op: "facade_arkitekt" }]); assert.ok(r.changed, r.fejl.join()); assert.equal(namedRooms(r.m).length, namedRooms(m).length);
});
test("fotobilleder: tagrende følger tagfoden, nedløb når jorden, og intet står i døren", async () => {
  const m = applyOps(HUSE[0], [{ op: "indret" }]).m, T = tagdetaljer(stacked(m)), b = bounds(m), Z = T.filter(([n]) => n === "zink"); assert.ok(Z.length >= 6); assert.ok(Z.some(([, s]) => Math.min(...s.pts.map((p) => p[2])) < -90), "nedløb når ned"); for (const [, s] of T) for (const p of s.pts) { assert.ok(p.every(Number.isFinite)); assert.ok(p[0] > b.minX - 900 && p[0] < b.maxX + 900 && p[1] > b.minY - 900 && p[1] < b.maxY + 900); }
  assert.ok(tagdetaljer(HUSE[2]).every(([n]) => n === "kapsel"), "fladt tag har kapsel og ingen tagrende"); assert.ok(murstik(m, "brick").length >= 5); assert.equal(murstik(m, "boardV").length, 0); assert.equal(roer([0, 0, 0], [0, 0, 1000], 50).pts.length, 24);
  const S = await fotoScene(m, { billeder: ["gade", "have"] }); for (const n of ["zink", "murstik", "gardin", "muld", "stern"]) assert.ok(S.dele.some((d) => d.mat === n), n);
  const doer = m.walls.flatMap((w) => { const g = wallGeom(w); return w.type === "int" ? [] : (w.openings || []).filter((o) => o.type === "door").map((o) => [(w.x1 + g.ux * o.pos) / 1000, (w.y1 + g.uy * o.pos) / 1000]); }), mu = S.dele.find((d) => d.mat === "muld"); for (let i = 0; i < mu.v.length; i += 3) for (const d of doer) assert.ok(Math.hypot(mu.v[i] - d[0], mu.v[i + 1] - d[1]) > 0.7, "bed foran døren");
  assert.deepEqual(bede(m, [{ x0: -1e6, y0: -1e6, x1: 1e6, y1: 1e6 }]).ting, [], "ingen bede på belægning");
});
