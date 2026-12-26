import test from "node:test";
import assert from "node:assert/strict";
import * as F from "../flere.js";
import { retFlere } from "../skema.js";
import { validateModel } from "../cad.js";
const V = (x1, y1, x2, y2, type = "ext", openings = []) => ({ x1, y1, x2, y2, type, thickness: type === "ext" ? 300 : 100, openings });
const D = (pos, type = "window", width = 1000) => ({ type, pos, width, height: type === "door" ? 2100 : 1200, sill: type === "door" ? 0 : 900 });
const hus = () => ({ wallHeight: 2500, walls: [V(0, 0, 8000, 0, "ext", [D(1500), D(4000)]), V(8000, 0, 8000, 5000), V(8000, 5000, 0, 5000), V(0, 5000, 0, 0), V(4000, 0, 4000, 5000, "int", [D(2500, "door", 800)])],
  items: [{ id: "a", type: "sofa", x: 1500, y: 2000, w: 2000, d: 900, rot: 0 }, { id: "b", type: "stol", x: 2500, y: 3500, w: 500, d: 500, rot: 0 }, { id: "c", type: "stol", x: 1500, y: 3900, w: 500, d: 500, rot: 0 }], labels: [], detalje: [{ id: "x", k: "linje", pts: [[5000, 1000], [6000, 1000]] }] });

test("ved: muren, døren og møblet findes under fingeren – møblet vinder ved siden af væggen", () => {
  const m = hus(); assert.equal(F.ved(m, [1500, 50], 200), "o0:0"); assert.equal(F.ved(m, [2700, 0], 200), "w0"); assert.equal(F.ved(m, [4000, 2500], 200), "o4:0"); assert.equal(F.ved(m, [1500, 2000], 200), "i:a"); assert.equal(F.ved(m, [6000, 3000], 200), "");
  m.items.push({ id: "k", type: "reol", x: 1000, y: 4700, w: 1000, d: 300, rot: 0 }); assert.equal(F.ved(m, [1000, 4720], 400), "i:k"); m.items.push({ id: "t", type: "taeppe", x: 2500, y: 3500, w: 3000, d: 2000, rot: 0 }); assert.equal(F.ved(m, [2500, 3500], 100), "i:b", "stolen før tæppet");
});
test("vælg alle af en slags og alle, der ligner", () => {
  const m = hus(); assert.equal(F.alle(m, "alt").size, 9); assert.equal(F.alle(m, "yder").size, 4); assert.equal(F.alle(m, "inder").size, 1); assert.equal(F.alle(m, "doere").size, 1); assert.deepEqual([...F.alle(m, "vinduer")], ["o0:0", "o0:1"]);
  assert.deepEqual([...F.ligner(m, new Set(["i:b"]))], ["i:b", "i:c"]); assert.equal(F.ligner(m, new Set(["o0:0"])).size, 2); assert.equal(F.ligner(m, new Set(["w1"])).size, 4); assert.equal(F.tekst(new Set(["i:a", "i:b", "w1", "o0:0"])), "1 væg, 1 dør/vindue, 2 møbler");
});
test("flyt: naboer strækkes med, åbninger bliver på plads, og umulige flytninger afvises", () => {
  const m = hus(), r = F.flyt(m, new Set(["w1"]), 1000, 0); assert.equal(r.m.walls[1].x1, 9000); assert.equal(r.m.walls[0].x2, 9000); assert.equal(r.m.walls[2].x1, 9000); assert.equal(r.m.walls[0].openings[0].pos, 1500); assert.ok(validateModel(r.m).ok);
  const v = F.flyt(m, new Set(["w3"]), -1000, 0); assert.equal(v.m.walls[0].x1, -1000); assert.equal(v.m.walls[0].openings[0].pos, 2500, "vinduet står samme sted i huset"); assert.ok(validateModel(v.m).ok);
  const i = F.flyt(m, new Set(["w4", "i:a", "i:b"]), 500, 0); assert.equal(i.m.walls[4].x1, 4500); assert.equal(i.m.items[0].x, 2000); assert.equal(i.m.walls[0].x2, 8000); assert.throws(() => F.flyt(m, new Set(["w1"]), -7900, 0));
  assert.deepEqual(m, hus(), "originalen røres ikke");
});
test("døre og vinduer: flyt langs væggen, bytter ikke numre rundt, kopi og slet", () => {
  const m = hus(), r = F.flyt(m, new Set(["o0:0", "o0:1"]), 300, 900); assert.deepEqual(r.m.walls[0].openings.map((o) => o.pos), [1800, 4300]); assert.deepEqual([...r.valgt].sort(), ["o0:0", "o0:1"]); assert.throws(() => F.flyt(m, new Set(["o0:0"]), 2400, 0), /oven i/); assert.throws(() => F.flyt(m, new Set(["o0:1"]), 9000, 0), /ende/);
  const forbi = F.flyt(m, new Set(["o0:0"]), 5000, 0); assert.deepEqual([...forbi.valgt], ["o0:1"]); assert.equal(forbi.m.walls[0].openings[1].pos, 6500);
  const k = F.flyt(m, new Set(["o4:0", "i:b"]), 500, -500, { kopi: true }); assert.equal(k.m.walls[4].openings.length, 2); assert.equal(k.m.items.length, 4); assert.equal(k.valgt.size, 2);
  const s = F.slet(m, new Set(["o0:0", "w4", "i:a", "d:x"])); assert.equal(s.walls.length, 4); assert.equal(s.walls[0].openings.length, 1); assert.equal(s.items.length, 2); assert.equal(s.detalje.length, 0); assert.throws(() => F.slet(m, F.alle(m, "alt")), /mindst én væg/); assert.throws(() => F.drej(m, new Set(["o0:0"])));
});
test("stil på linje, fordel jævnt og ret alle på én gang", () => {
  const m = hus(), v = F.juster(m, new Set(["i:a", "i:b", "i:c"]), "v"); assert.deepEqual(v.items.map((t) => t.x - t.w / 2), [500, 500, 500]); const cy = F.juster(m, new Set(["i:b", "i:c"]), "cy"); assert.equal(cy.items[1].y, cy.items[2].y);
  const f = F.juster(m, new Set(["i:a", "i:b", "i:c"]), "fy"), S = [...f.items].sort((p, q) => p.y - q.y), l = (p, q) => q.y - q.d / 2 - p.y - p.d / 2; assert.ok(Math.abs(l(S[0], S[1]) - l(S[1], S[2])) <= 1); assert.throws(() => F.juster(m, new Set(["i:a"]), "v")); assert.throws(() => F.juster(m, new Set(["i:a", "i:b"]), "fx"), /tre/);
  const G = F.felter(m, new Set(["w1", "w4", "o0:0", "o0:1"])); assert.deepEqual(G.map((g) => g.art), ["w", "o"]); assert.equal(G[0].felter[0].flere, true); assert.equal(G[1].felter[0].v, "1000"); const r = retFlere(m, G[1].skema, G[1].ids, "width", "1200"); assert.equal(r.ok, 2); assert.ok(r.m.walls[0].openings.every((o) => o.width === 1200));
});
test("en streg på et låst lag kan ikke flyttes eller slettes sammen med andet", () => { const m = { ...hus(), lag: [{ navn: "Detaljer", farve: "auto", vis: true, laas: true }] }; assert.throws(() => F.flyt(m, new Set(["d:x", "i:a"]), 10, 0), /låst/); assert.throws(() => F.slet(m, new Set(["d:x"])), /låst/); assert.equal(F.alle(m, "streger").size, 0); });
