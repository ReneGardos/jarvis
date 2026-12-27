// Afstande mellem ting, låse der holdes, og Jarvis der går planen igennem.
import test from "node:test";
import assert from "node:assert/strict";
import { afstand, bestemt, del, flytDel, mellem, naboer, saetMellem } from "../afstand.js";
import * as B from "../bindinger.js";
import { gennemgaa, husk, taenk } from "../plantaenk.js";
import { udfoerAfstand } from "../afstand-ord.js";
import { looksLikeEdit } from "../cad-ops.js";
import { levelView, mergeLevel } from "../levels.js";
import { validateModel } from "../cad.js";

const v = (x1, y1, x2, y2, type = "ext", openings = []) => ({ x1, y1, x2, y2, type, thickness: type === "int" ? 100 : 400, openings });
const vin = (pos, width = 1200) => ({ type: "window", pos, width, height: 1200, sill: 900 }), doer = (pos, width = 900, x = {}) => ({ type: "door", pos, width, height: 2100, sill: 0, ...x });
/** 12 × 8 m med en gang på tværs: stue mod syd, to værelser mod nord. w4 = gangens sydvæg, w5 = gangens nordvæg, w6 = væg mellem værelserne. */
const hus = () => ({ wallHeight: 2600, roof: { type: "gable", pitch: 25 },
  walls: [v(0, 0, 12000, 0, "ext", [vin(3000), vin(8000)]), v(12000, 0, 12000, 8000), v(12000, 8000, 0, 8000, "ext", [vin(3000)]), v(0, 8000, 0, 0), v(0, 3500, 12000, 3500, "int", [doer(6000)]), v(0, 5000, 12000, 5000, "int", [doer(3000), doer(9000)]), v(6000, 5000, 6000, 8000, "int")],
  labels: [{ x: 6000, y: 1700, text: "Stue" }, { x: 6000, y: 4250, text: "Gang" }, { x: 3000, y: 6500, text: "Værelse 1" }, { x: 9000, y: 6500, text: "Værelse 2" }],
  items: [{ id: "s", type: "sofa", x: 2000, y: 2900, w: 2200, d: 900, rot: 0 }, { id: "b", type: "sofabord", x: 2000, y: 1900, w: 1100, d: 600, rot: 0 }] });
const mm = (m, a, b, o) => afstand(m, a, b, o)?.mm;

test("afstand: fra flade til flade, fra midte til midte, og ingen mellem to vægge på tværs", () => {
  const m = hus(); assert.equal(mm(m, "w4", "w5"), 1400); assert.equal(mm(m, "w4", "w5", { maal: "midte" }), 1500);
  assert.deepEqual(mellem(m, "w4", "w6"), []); assert.equal(mm(m, "i:s", "i:b"), 2450 - 2200);
  assert.equal(mm(m, "o5:0", "w6"), 6000 - 50 - 3450); assert.equal(mm(m, "o0:0", "o0:1"), 8000 - 600 - 3600);
  m.site = { grundPts: [[-3000, -5000], [15000, -5000], [15000, 12000], [-3000, 12000]] }; assert.equal(mm(m, "w0", "s0"), 4800); m.site.grundPts[1][1] = -6000; assert.equal(afstand(m, "w0", "s0").led, "fri");
});
test("naboer: en dør måles til den rigtige væg i rummet, ikke til enden af en lang væg", () => {
  const m = hus(), N = naboer(m, "o2:0").filter((n) => n.led === "x"); assert.deepEqual(N.map((n) => n.k).sort(), ["w1", "w6"]); assert.equal(N.find((n) => n.k === "w6").mm, 9000 - 600 - 6050);
  assert.equal(naboer(m, "i:s").find((n) => n.retning === "nord").k, "w4"); assert.match(bestemt(m, "o2:0"), /^vinduet i Værelse 2 mod nord$/);
});
test("saetMellem flytter den letteste, tager væggene med og afviser det umulige", () => {
  const m = hus(); let r = saetMellem(m, "i:s", "i:b", 400); assert.equal(mm(r.m, "i:s", "i:b"), 400); assert.ok(["i:s", "i:b"].includes(r.flyttet));
  r = saetMellem(m, "w4", "w5", 1200, { flyt: "a" }); assert.equal(r.m.walls[4].y1, 3700); assert.equal(r.m.walls[5].y1, 5000); assert.ok(validateModel(r.m).ok);
  assert.match(saetMellem(m, "o5:0", "w6", 5930, { flyt: "a" }).fejl, /plads|væg/); assert.match(saetMellem(m, "w4", "w6", 500).fejl, /vinkelret/); assert.match(flytDel(m, "o5:0", "y", 100).fejl, /sidder i væggen/);
  assert.equal(JSON.stringify(m), JSON.stringify(hus()), "tegningen må ikke ændres undervejs");
});
test("en låst afstand holdes: den anden følger med, og en lettere ting skubber aldrig en væg", () => {
  const l = B.laasAfstand(hus(), "w4", "w5").m, f = flytDel(l, "w5", "y", 300), h = B.hold(l, f.m); assert.equal(h.m.walls[5].y1, 5300); assert.equal(h.m.walls[4].y1, 3800); assert.equal(h.fulgte.length, 1);
  const s = B.laasAfstand(hus(), "i:s", "w4").m, g = B.hold(s, flytDel(s, "i:s", "y", -400).m); assert.equal(del(g.m, "i:s").t.y, 2900); assert.match(g.tekst, /er låst/); assert.equal(g.m.walls[4].y1, 3500);
  const k = B.hold(s, flytDel(s, "w4", "y", 200).m); assert.equal(del(k.m, "i:s").t.y, 3100);
});
test("mindst: der må gerne være mere, men ikke mindre", () => {
  const l = B.laasAfstand(hus(), "i:s", "i:b", { art: "mindst", mm: 200 }).m; assert.equal(B.hold(l, flytDel(l, "i:b", "y", -300).m).m.items[1].y, 1600);
  const h = B.hold(l, flytDel(l, "i:b", "y", 300).m); assert.ok(mm(h.m, "i:s", "i:b") >= 199);
});
test("en ting, der bliver stående, kan ikke skubbes – og modstridende låse forklares", () => {
  let m = B.laasPos(hus(), "w5").m; const h = B.hold(m, flytDel(m, "w5", "y", 300).m); assert.equal(h.m.walls[5].y1, 5000);
  m = B.laasPos(B.laasAfstand(m, "w4", "w5").m, "w4").m; const r = B.hold(m, B.skift(m, B.liste(m)[1].id, 1000)); assert.match(r.fejl, /låst/);
});
test("lige langt, ens bredde og på linje", () => {
  let m = hus(); m.walls[0].openings = [vin(2000), vin(4000, 1000), vin(9500)]; let r = B.laasLige(m, ["w3", "o0:0", "o0:1", "o0:2", "w1"]); m = B.hold(null, r.m).m; const N = naboer(m, "o0:1").filter((n) => n.led === "x").map((n) => n.mm); assert.ok(Math.abs(N[0] - N[1]) < 2, String(N));
  const e = B.hold(null, B.laasEns(m, ["o0:0", "o0:1"]).m).m; assert.equal(new Set([e.walls[0].openings[0].width, e.walls[0].openings[1].width]).size, 1);
  const f = B.laasFlugt(hus(), "o0:0", "o5:0").m, g = B.hold(null, f).m; assert.equal(del(g, "o0:0").b[0] + del(g, "o0:0").b[2], del(g, "o5:0").b[0] + del(g, "o5:0").b[2]);
  assert.match(B.laasLige(hus(), ["w3", "w6", "w1"]).fejl, /væg midt i/);
});
test("møbellag og forslag: et låst møbel flyttes ikke, et skjult tæller ikke, og låsen hviler i det andet forslag", () => {
  const m = { ...hus(), mlag: { laas: ["moebler"] } }; assert.match(flytDel(m, "i:s", "y", -100).fejl, /møbellagene/); assert.ok(!naboer({ ...hus(), mlag: { skjul: ["moebler"] } }, "i:s").some((n) => n.k === "i:b"));
  const l = B.laasAfstand(hus(), "i:s", "i:b").m, B2 = { ...l, items: [], forslag: [{ id: "f1", items: l.items }, { id: "f2", items: [] }], forslagNu: "f2" }; assert.equal(B.liste(B.hold(l, B2).m).length, 1);
});
test("låse på noget slettet forsvinder, og en kopi af en låst væg er ikke låst", () => {
  const l = B.laasAfstand(hus(), "i:s", "i:b").m, n = structuredClone(l); n.items.pop(); assert.equal(B.liste(B.hold(l, n).m).length, 0);
  const w = B.laasPos(hus(), "w6").m; w.walls.push(structuredClone(w.walls[6])); w.walls[7].x1 = w.walls[7].x2 = 8000; const o = B.laasPos(w, "w7").m; assert.notEqual(o.walls[6].bid, o.walls[7].bid);
});
test("låse på 1. sal gemmes på etagen, også til en ydervæg", () => {
  const m = { ...hus(), floors: 2, levels: { 1: { walls: [v(5000, 0, 5000, 8000, "int")], items: [], labels: [] } } }, lv = levelView(m, 1), i = lv.walls.findIndex((w) => w.type === "int"), r = B.laasAfstand(lv, "w" + i, "w3"); assert.ok(r.m, r.fejl);
  const n = mergeLevel(m, 1, r.m), igen = levelView(n, 1); assert.equal(B.liste(n).length, 0); assert.equal(B.liste(igen).length, 1); assert.ok(B.tilstand(igen, igen.bindinger[0]).ok); assert.match(flytDel(igen, "w3", "x", 100).fejl, /stueplanen/);
});
test("planen gås igennem: skæve vægge, dør i møbel, høj overkant – og låsene holdes", () => {
  const m = hus(); m.walls.push(v(6060, 0, 6060, 3500, "int")); m.walls[0].openings = [vin(3000), { ...vin(9000), sill: 1000 }]; m.items.push({ id: "k", type: "garderobe", x: 3000, y: 5400, w: 1200, d: 600, rot: 180 });
  const F = taenk(m).map((f) => f.id.split("-")[0]); assert.ok(F.includes("flugt"), String(F)); assert.ok(F.includes("top"), String(F));
  const g = gennemgaa(m); assert.ok(g.trin.length >= 2); assert.ok(g.efter < g.foer); assert.ok(validateModel(g.m).ok); assert.equal(taenk(g.m).filter((f) => f.id.startsWith("flugt")).length, 0);
  const l = B.laasPos(B.laasPos(m, "w7").m, "w6").m; assert.ok(!gennemgaa(l).trin.some((t) => t.id.startsWith("flugt")), "en låst væg må ikke flyttes"); assert.equal(gennemgaa(m, { uden: g.trin.map((t) => t.id) }).trin.filter((t) => g.trin.some((q) => q.id === t.id)).length, 0);
});
test("en smal gang bliver 1 m", () => { const m = hus(); m.walls[5].y1 = m.walls[5].y2 = 4400; m.walls[6].y1 = 4400; m.labels[1].y = 3950; const f = taenk(m).find((q) => q.id.startsWith("gang")); assert.ok(f); assert.equal(mm(f.brug(m), "w4", "w5"), 1000); });
test("husk: et skrevet mål kan holdes med ét tryk, men foreslås ikke to gange", () => { const r = B.skriv(hus(), "w4", "w5", 1200), h = husk(r.m, r.sat); assert.match(h.tekst, /1,20 m/); const n = h.brug(r.m); assert.equal(B.liste(n)[0].mm, 1200); assert.equal(husk(n, r.sat), null); const s = B.skriv(n, "w4", "w5", 1300); assert.equal(B.liste(s.m)[0].mm, 1300); });
test("med ord: spørg, sæt, hold og løsn", () => {
  const m = hus(), S = (t, x = m, o) => udfoerAfstand(t, x, o);
  assert.match(S("Hvor langt er der fra sofaen til sofabordet?").tekst, /25 cm/); assert.equal(mm(S("sæt sofabordet 40 cm fra sofaen").m, "i:s", "i:b"), 400);
  let r = S("hold mindst 80 cm mellem sofaen og væggen mod vest"); assert.ok(r.changed); assert.equal(B.liste(r.m)[0].art, "mindst"); r = S("lås afstanden mellem sofaen og væggen mod nord"); assert.equal(B.liste(r.m)[0].mm, 100); assert.ok(S("løsn alle låse", r.m).changed);
  assert.equal(S("gå planen igennem").gennem, true); assert.equal(mm(S("sæt vinduet i værelse 1 1 m fra væggen mod vest").m || m, "o2:0", "w6") > 0, true); assert.ok(S("lås den", m, { valgt: "w6" }).changed);
  for (const t of ["flyt væggen mod nord 50 cm", "sæt et vindue 1 m fra døren", "gør stuen større", "sæt en sofa i stuen", "flyt vinduet 30 cm til højre", "skift ydervæggene til træskelet"]) assert.equal(S(t), null, t);
  assert.ok(looksLikeEdit("hold mindst 80 cm mellem sofaen og væggen mod vest", m)); assert.ok(looksLikeEdit("gå planen igennem", m)); assert.ok(!looksLikeEdit("hvor langt er der til Aarhus", m));
});
