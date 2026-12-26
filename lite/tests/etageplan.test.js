// Huse i to etager: egne planer, trappe der passer sammen, og lav garage
import { iSkabelon } from "../drej-hus.js";
import test from "node:test";
import assert from "node:assert/strict";
import { addGarage, erEngelsk, husFraTekst, removeGarage } from "../arkitekt-ord.js";
import { applyOps, namedRooms } from "../cad-ops.js";
import { bounds, openingColumns, stacked, validateModel, wallBoxes } from "../cad.js";
import { deckPlates, itemsOn, levelView, mergeLevel, stairHoles, stairRise, stairSteps } from "../levels.js";
import { husMaal } from "../maal.js";

const rum = (m, k) => namedRooms(levelView(m, k)), navne = (m, k) => rum(m, k).map((r) => r.navn).join(" "), hus = (t) => { const h = husFraTekst(t); assert.ok(h, t); return h; };
const SAET = ["Tegn et hus på 180 m² i to etager med fire værelser", "Tegn et hus på 140 m² i to etager med tre værelser", "Tegn et hus på 240 m² i to plan med seks værelser og to bade", "Design a two storey house of 150 square meters with three bedrooms", "Tegn et hus på 160 m² i to plan med tre værelser, to bade og kontor, fladt tag", "Tegn et hus på 11 x 10 meter i to etager med fire værelser", "Tegn et hus på 160 m² i to etager med et værelse"];

test("opholdsrum nede, soverum oppe, ingen rum tabt og ingen dobbelte køkkener", () => {
  for (const t of SAET) { const { m } = hus(t), ned = navne(m, 0), op = navne(m, 1); assert.equal(m.floors, 2, t); assert.match(ned, /Køkken/); assert.match(ned, /Stue/); assert.match(ned, /Entré/); assert.match(ned, /Toilet|Bad/, "toilet i stueplan"); assert.doesNotMatch(op, /Køkken|Stue|Entré/); assert.match(op, /Soveværelse/); assert.match(op, /Bad/); for (const k of [0, 1]) assert.deepEqual(validateModel(levelView(m, k)).errors, [], t); }
  const { m } = hus(SAET[0]); assert.equal((navne(m, 0) + " " + navne(m, 1)).match(/værelse/gi).length, 4); const b = hus(SAET[4]).m; assert.match(navne(b, 0) + navne(b, 1), /Kontor/); assert.equal(b.roof.type, "flat");
});
test("arealet passer, og rummene har brugbar størrelse", () => {
  for (const [t, a] of [[SAET[0], 180], [SAET[1], 140], [SAET[2], 240]]) assert.ok(Math.abs(husMaal(hus(t).m).m2 * 2 - a) < 1.5, t); const x = husMaal(hus(SAET[5]).m); assert.deepEqual([x.w, x.d], [11000, 10000]);
  for (const t of SAET) for (const k of [0, 1]) for (const r of rum(hus(t).m, k)) { const w = r.bbox.x1 - r.bbox.x0, d = r.bbox.y1 - r.bbox.y0; if (/værelse|stue|køkken|kontor/i.test(r.navn)) assert.ok(r.area >= 6.5 && Math.min(w, d) >= 2050, `${t}: ${r.navn} ${r.area}`); }
});
test("alle rum har en dør, og hvert opholdsrum har et vindue", () => {
  for (const t of SAET) for (const k of [0, 1]) { const v = levelView(hus(t).m, k), ved = (r, o, w) => { const L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1), x = w.x1 + ((w.x2 - w.x1) * o.pos) / L, y = w.y1 + ((w.y2 - w.y1) * o.pos) / L; return x > r.bbox.x0 - 450 && x < r.bbox.x1 + 450 && y > r.bbox.y0 - 450 && y < r.bbox.y1 + 450; };
    for (const r of rum({ ...v, floors: 1 }, 0)) { const O = v.walls.flatMap((w) => (w.openings || []).filter((o) => ved(r, o, w)).map((o) => ({ ...o, ude: w.type === "ext" }))); assert.ok(O.some((o) => o.type === "door"), `${t}: ingen dør til ${r.navn}`); if (/værelse|stue|køkken|kontor/i.test(r.navn)) assert.ok(O.some((o) => o.ude && o.type === "window"), `${t}: intet vindue i ${r.navn}`); } }
});
/** Huset, som det vender i skabelonen – reglerne for trappen er målt i den retning. */
const skabelon = (m) => { let u; iSkabelon(m, (x) => ((u = x), { m: x })); return u; };
test("trappen står i entréen, når næste gulv, har hul i dækket og ender ved gangen", () => {
  for (const t of SAET) { const m = skabelon(hus(t).m), s = itemsOn(m, 0).find((i) => i.type === "trappe"), n = stairSteps(stairRise(m, 0)), E = rum(m, 0).find((r) => r.navn === "Entré"), T = rum(m, 1).find((r) => r.navn === "Trappe"); assert.ok(stairRise(m, 0) / n <= 200); const skridt = 2 * (stairRise(m, 0) / n) + s.d / n; assert.ok(skridt > 590 && skridt < 640, String(skridt)); for (const [r, y] of [[E, 0], [T, 0]]) assert.ok(s.x - 450 >= r.bbox.x0 - 80 && s.x + 450 <= r.bbox.x1 + 80 && Math.max(s.y - s.d / 2 - r.bbox.y0, r.bbox.y1 - s.y - s.d / 2) > 750 + y, r.navn); assert.equal(stairHoles(m, 1).length, 1); assert.equal(deckPlates(m)[0].holes.length, 1);
    const w = m.levels[1].walls[0]; assert.ok(w.openings.some((o) => o.open && Math.abs(w.x1 + Math.sign(w.x2 - w.x1) * o.pos - s.x) < 5), "åbning fra trappen til gangen"); }
});
test("garage: kun i stueplan, rummene ovenpå flyder ikke ud over den, og den kan fjernes igen", () => {
  const a = hus(SAET[0]).m, m = hus("Tegn et hus på 180 m² i to etager med fire værelser og garage").m; assert.match(navne(m, 0), /Garage/); assert.doesNotMatch(navne(m, 1), /Garage/); assert.ok(rum(m, 1).every((r) => r.area < 20), navne(m, 1)); assert.equal(rum(m, 1).length, rum(a, 1).length); assert.ok(stacked(m).walls.some((w) => w.facade));
  const f = removeGarage(m); assert.deepEqual(f.levels[1].ext, a.levels[1].ext); assert.equal(f.roofParts, undefined); assert.ok(addGarage(f).m.roofParts.length === 1);
  const v = levelView(m, 1), n = mergeLevel(m, 1, { ...v, labels: v.labels }); assert.deepEqual(n.levels[1].ext, m.levels[1].ext); assert.equal(n.levels[1].walls.length, m.levels[1].walls.length);
});
test("indret møblerer begge etager og lader trappen stå; ord om etager er ærlige", () => {
  const { m } = hus(SAET[0]), r = applyOps(m, [{ op: "indret" }]); assert.equal(r.m.items.filter((i) => i.type === "trappe").length, 1); assert.ok(r.m.items.length > 6); assert.ok(r.m.levels[1].items.some((i) => /seng/.test(i.type))); const igen = applyOps(r.m, [{ op: "indret" }]).m; assert.equal(igen.items.length, r.m.items.length); assert.ok(applyOps(r.m, [{ op: "ryd_moebler" }]).m.items.some((i) => i.type === "trappe"));
  assert.match(hus("Tegn et hus på 90 m² i to etager med tre værelser").antagelser.join(), /kan ikke være på 90 m²/); assert.match(hus("Tegn et hus i 3 etager på 300 m²").antagelser.join(), /kopier af stueplanen/); assert.match(applyOps(hus("Tegn et hus på 120 m² med tre værelser").m, [{ op: "etager", antal: 2 }]).gjort.join(), /har fået en 1\. sal med egne rum/);
  assert.equal(erEngelsk("Tegn et hus i to plan med to bade"), false); assert.equal(erEngelsk("move the wall to the left"), true);
});
test("forskudte vinduer over hinanden: væggen lukker ved siden af dem", () => {
  const o = [{ pos: 2000, width: 1200, height: 1200, sill: 900 }, { pos: 2800, width: 1200, height: 1200, sill: 3800 }], c = openingColumns(o); assert.deepEqual(c.map((s) => [s.a, s.b, s.gaps.length]), [[1400, 2200, 1], [2200, 2600, 2], [2600, 3400, 1]]);
  const w = { x1: 0, y1: 0, x2: 6000, y2: 0, thickness: 300, type: "ext", openings: o }, B = wallBoxes({ wallHeight: 5500, walls: [w] }), daek = (x, z) => B.some((b) => { const X = b.corners.map((p) => p[0]), Z = b.corners.map((p) => p[2]); return x > Math.min(...X) && x < Math.max(...X) && z > Math.min(...Z) && z < Math.max(...Z); }); assert.ok(!daek(2000, 1500)); assert.ok(!daek(2800, 4400)); assert.ok(daek(3000, 1500), "hul i væggen ved siden af vinduet"); assert.ok(daek(1600, 4400)); void bounds;
});
test("fotobillede: der er hul i loft og gulv over trappen", async () => {
  const { fotoScene } = await import("../foto-blender.js"), { m } = hus(SAET[0]), S = await fotoScene(m, { billeder: ["gade"] }), t = m.items[0], x = t.x / 1000, y = t.y / 1000, T = S.dele.filter((d) => /^(loft|gulv_|maling_hvid)/.test(d.mat)).flatMap((d) => d.f.filter((f) => f.every((i) => Math.abs(d.v[i * 3 + 2] - d.v[f[0] * 3 + 2]) < 1e-6)).map((f) => ({ z: d.v[f[0] * 3 + 2], X: f.map((i) => d.v[i * 3]), Y: f.map((i) => d.v[i * 3 + 1]) })));
  assert.deepEqual(T.filter((f) => f.z > 2.4 && f.z < 3.1 && x > Math.min(...f.X) && x < Math.max(...f.X) && y > Math.min(...f.Y) && y < Math.max(...f.Y)).map((f) => f.z), []);
});
