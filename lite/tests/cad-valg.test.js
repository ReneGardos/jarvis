// Vælg (ramme, lasso, streg, rum, filter), funktioner på det valgte, og vægge der mødes rigtigt
import test from "node:test";
import assert from "node:assert/strict";
import * as V from "../cad-valg.js";
import * as S from "../cad-samling.js";
import * as F from "../cad-funktion.js";
import { detectRooms } from "../cad-plan.js";
import { wallGeom } from "../cad.js";
import { skift } from "../moebel-lag.js";
import { husFraTekst } from "../arkitekt-ord.js";

const vaeg = (x1, y1, x2, y2, type = "ext", openings = [], thickness = type === "int" ? 100 : 300) => ({ x1, y1, x2, y2, type, thickness, openings });
/** Et hus på 10 × 6 m med en skillevæg i x = 4000. */
const hus = () => ({ wallHeight: 2600, walls: [vaeg(0, 0, 10000, 0, "ext", [{ type: "window", pos: 7000, width: 1200, height: 1200, sill: 900 }]), vaeg(10000, 0, 10000, 6000), vaeg(10000, 6000, 0, 6000), vaeg(0, 6000, 0, 0), vaeg(4000, 0, 4000, 6000, "int", [{ type: "door", pos: 3000, width: 900, height: 2100, sill: 0 }])],
  items: [{ id: "sofa", type: "sofa", x: 7000, y: 3000, w: 2000, d: 900, rot: 0 }, { id: "seng", type: "seng", x: 1500, y: 4000, w: 1600, d: 2000, rot: 0 }], labels: [{ x: 7000, y: 3500, text: "Stue" }, { x: 2000, y: 2000, text: "Værelse" }], detalje: [] });
const A = (s) => [...s].sort(), ender = (w) => [w.x1, w.y1, w.x2, w.y2];

test("ramme: helt inde eller alt den rører, og filter på slags", () => {
  const m = hus(), P = V.firkant([3500, -500], [10500, 6500]);
  assert.deepEqual(A(V.iFlade(m, P)), ["i:sofa", "w1", "w4"]); assert.deepEqual(A(V.iFlade(m, P, { roerer: true })), ["i:sofa", "w0", "w1", "w2", "w4"]);
  assert.deepEqual(A(V.iFlade(m, P, { roerer: true, hvad: new Set(["inder"]) })), ["w4"]); assert.deepEqual(A(V.iFlade(m, P, { hvad: new Set(["vinduer", "doere"]) })), ["o0:0", "o4:0"]); assert.deepEqual(A(V.iFlade(m, P, { hvad: new Set(["moebler"]) })), ["i:sofa"]);
  assert.equal(V.roerer([[0, 0], [5, 5]]), false); assert.equal(V.roerer([[0, 0], [-5, 5]]), true);
});
test("lasso, streg, rum og væglinje", () => {
  const m = hus(); assert.deepEqual(A(V.iFlade(m, [[5500, 2000], [8500, 2000], [8600, 4200], [5400, 4100]])), ["i:sofa"]);
  assert.deepEqual(A(V.langsStreg(m, [[1000, 1000], [7000, 1000], [7000, 3000]])), ["i:sofa", "w4"]);
  const r = detectRooms(m).find((q) => q.name === "Stue"); assert.deepEqual(A(V.iRummet(m, r)), ["i:sofa", "w0", "w1", "w2", "w4"]); assert.deepEqual(A(V.iRummet(m, r, { hvad: new Set(["vinduer", "moebler"]) })), ["i:sofa", "o0:0"]);
  const n = { walls: [vaeg(0, 0, 3000, 0), vaeg(3000, 0, 6000, 0), vaeg(6000, 0, 6000, 3000)] }; assert.deepEqual(A(V.vaeglinje(n, new Set(["w0"]))), ["w0", "w1"]);
  assert.deepEqual(A(V.saml(new Set(["a", "b"]), ["b", "c"], "fra")), ["a"]); assert.deepEqual(A(V.saml(new Set(["a"]), ["c"], "til")), ["a", "c"]);
});
test("låste møbler vælges ikke", () => { const m = skift(hus(), "laas", "moebler", true), k = V.iFlade(m, V.firkant([-1000, -1000], [11000, 7000])); assert.ok(k.has("w0")); assert.ok(!k.has("i:sofa")); });

test("samling: hul, forbi, åbent hjørne og dobbelt væg findes og rettes", () => {
  const m = { walls: [vaeg(0, 0, 10000, 0), vaeg(10000, 0, 10000, 6000), vaeg(10000, 6000, 0, 6000), vaeg(0, 6000, 0, 200), vaeg(4000, 250, 4000, 6300, "int"), vaeg(6000, 3000, 9000, 3000, "int"), vaeg(7000, 3000, 8000, 3000, "int")] };
  const f = S.fejl(m); assert.deepEqual(f.map((q) => q.slags).sort(), ["dobbelt", "hul", "hul", "stikker"]);
  const r = S.retAlle(m); assert.equal(r.antal, 4); assert.equal(S.fejl(r.m).length, 0); assert.equal(r.m.walls.length, 6); assert.deepEqual(ender(r.m.walls[4]), [4000, 0, 4000, 6000]); assert.deepEqual(ender(r.m.walls[3]), [0, 6000, 0, 0]);
  const aaben = { walls: [vaeg(0, 0, 4800, 0), vaeg(5000, 200, 5000, 3000)] }, h = S.fejl(aaben); assert.equal(h[0].slags, "hjoerne"); const n = S.retFejl(aaben, h[0]); assert.deepEqual(ender(n.walls[0]), [0, 0, 5000, 0]); assert.deepEqual(ender(n.walls[1]), [5000, 0, 5000, 3000]);
  assert.equal(S.fejl(hus()).length, 0);
});
test("et hus tegnet af Jarvis har ingen fejl i samlingerne", () => { for (const t of ["Tegn et hus på 140 m² med tre værelser", "Tegn et hus på 90 m² med to værelser"]) { const m = husFraTekst(t).m; assert.deepEqual(S.fejl(m).map((f) => f.tekst), [], t); } });
test("saml to vægge: T, hjørne og på linje – åbninger bliver, hvor de er", () => {
  const m = { walls: [vaeg(0, 0, 10000, 0), vaeg(4000, 1500, 4000, 5000, "int", [{ type: "door", pos: 1000, width: 900 }])] }, r = S.samlTo(m, 1, 0); assert.equal(r.art, "T"); assert.deepEqual(ender(r.m.walls[1]), [4000, 0, 4000, 5000]); assert.equal(r.m.walls[1].openings[0].pos, 2500);
  const l = S.samlTo({ walls: [vaeg(0, 0, 4000, 0), vaeg(6000, 1000, 6000, 4000)] }, 0, 1); assert.equal(l.art, "L"); assert.deepEqual(ender(l.m.walls[0]), [0, 0, 6000, 0]); assert.deepEqual(ender(l.m.walls[1]), [6000, 0, 6000, 4000]);
  const e = S.samlTo({ walls: [vaeg(0, 0, 3000, 0, "int", [{ type: "door", pos: 500, width: 800 }]), vaeg(8000, 0, 5000, 0, "int", [{ type: "door", pos: 1000, width: 800, hs: false, vend: false }])] }, 0, 1); assert.equal(e.art, "linje"); assert.equal(e.m.walls.length, 1); assert.deepEqual(e.m.walls[0].openings.map((o) => [o.pos, !!o.vend, !!o.hs]), [[500, false, false], [7000, true, true]]);
  assert.throws(() => S.samlTo(hus(), 4, 4)); assert.throws(() => S.samlTo({ walls: [vaeg(0, 0, 9000, 0), vaeg(4000, -3000, 4000, 3000)] }, 0, 1), /krydser/); assert.throws(() => S.samlTo({ walls: [vaeg(0, 0, 9000, 0), vaeg(0, 3000, 9000, 3000)] }, 0, 1), /ved siden af/);
});
test("en dør i vejen giver en fejl i stedet for at forsvinde", () => { const m = { walls: [vaeg(0, 0, 9000, 0, "int", [{ type: "door", pos: 7000, width: 900 }]), vaeg(5000, 1000, 5000, 4000, "int")] }; assert.throws(() => S.hjoerne(m, 0, 1, { pi: [1000, 0] }), /i vejen/); });
test("trim fjerner netop det stykke, man rammer – også midt i væggen", () => {
  const m = { walls: [vaeg(0, 0, 9000, 0, "int", [{ type: "door", pos: 1500, width: 900 }, { type: "door", pos: 4500, width: 900 }]), vaeg(3000, -2000, 3000, 2000, "int"), vaeg(6000, -2000, 6000, 2000, "int")] }, r = S.klip(m, 0, [4000, 0]); assert.equal(r.m.walls.length, 4); assert.deepEqual(r.m.walls.slice(0, 2).map(ender), [[0, 0, 3000, 0], [6000, 0, 9000, 0]]); assert.equal(r.tabt, 1); assert.equal(r.m.walls[0].openings.length, 1);
  const s = S.klip(m, 0, [8000, 0]); assert.deepEqual(ender(s.m.walls[0]), [0, 0, 6000, 0]); assert.throws(() => S.klip({ walls: [vaeg(0, 0, 9000, 0)] }, 0, [100, 0]), /Ingen vægge/);
});
test("forlæng og del", () => {
  const m = { walls: [vaeg(0, 0, 9000, 0), vaeg(3000, 2000, 3000, 4000, "int")] }; assert.deepEqual(ender(S.forlaeng(m, 1, [3000, 2100]).m.walls[1]), [3000, 0, 3000, 4000]); assert.throws(() => S.forlaeng(m, 1, [3000, 3900]), /ingen væg/);
  const d = S.del(hus(), 0, [4080, 0]); assert.equal(d.m.walls.length, 6); assert.deepEqual(d.m.walls.slice(0, 2).map(ender), [[0, 0, 4000, 0], [4000, 0, 10000, 0]]); assert.equal(d.m.walls[1].openings[0].pos, 3000); assert.throws(() => S.del(hus(), 0, [7000, 0]), /dør eller et vindue/);
});
test("hjørne: skarpt, rundt og skåret", () => {
  const m = { walls: [vaeg(0, 0, 6000, 0), vaeg(6000, 0, 6000, 5000)] }, r = S.hjoerne(m, 0, 1, { r: 1500 }).m, B = r.walls.filter((w) => w.bue); assert.ok(B.length >= 5); assert.deepEqual(ender(r.walls[0]), [0, 0, 4500, 0]); assert.deepEqual(ender(r.walls[1]), [6000, 1500, 6000, 5000]); for (const w of B) assert.ok(Math.abs(Math.hypot(w.x1 - 4500, w.y1 - 1500) - 1500) < 3);
  const k = S.hjoerne(m, 0, 1, { r: 1000, slags: "skaar" }).m; assert.deepEqual(ender(k.walls[2]), [5000, 0, 6000, 1000]); assert.throws(() => S.hjoerne(m, 0, 1, { r: 9000 }), /for korte/);
});
test("vinduer på etagen ovenpå bliver på plads, når væggen under deles, forlænges eller samles", () => {
  const m = { ...hus(), levels: { 1: { ext: [[{ type: "window", pos: 8000, width: 1000 }], [], [], []], walls: [] } } }, d = S.del(m, 0, [4000, 0]).m; assert.equal(d.levels[1].ext.length, 5); assert.equal(d.levels[1].ext[1][0].pos, 4000);
  const s = S.paaEnLinje(d, 0, 1); assert.equal(s.levels[1].ext.length, 4); assert.equal(s.levels[1].ext[0][0].pos, 8000); assert.equal(s.walls[0].openings[0].pos, 7000);
});
test("på øvre etager røres ydervæggene ikke", () => { const m = { ...hus(), _level: 1 }; assert.throws(() => S.del(m, 0, [4000, 0]), /stueplanet/); assert.throws(() => F.drej(m, new Set(["w0"]), [0, 0], 90), /stueplanet/); });
test("en ny væg går selv det sidste stykke ud til væggen", () => { const m = hus(); m.walls.push(vaeg(4000, 3000, 9750, 3000, "int")); assert.deepEqual(ender(S.samlNy(m).walls[5]), [4000, 3000, 10000, 3000]); m.walls[5].x2 = 8000; assert.deepEqual(ender(S.samlNy(m).walls[5]), [4000, 3000, 8000, 3000]); });

test("flyt med og uden naboer, og flere kopier", () => {
  const m = hus(), a = F.flyt(m, new Set(["w1"]), 1000, 0); assert.equal(a.m.walls[0].x2, 11000); const b = F.flyt(m, new Set(["w1"]), 1000, 0, { naboer: false }); assert.equal(b.m.walls[0].x2, 10000); assert.equal(b.m.walls[1].x1, 11000);
  const k = F.kopi(m, new Set(["i:sofa"]), 0, -1000, 3); assert.equal(k.m.items.length, 5); assert.deepEqual(k.m.items.slice(2).map((t) => t.y), [2000, 1000, 0]); assert.equal(k.valgt.size, 3); assert.throws(() => F.kopi(m, new Set(["i:sofa"]), 0, 0));
});
test("drej om et punkt og spejl", () => {
  const m = hus(), d = F.drej(m, new Set(["i:sofa", "w4"]), [4000, 0], 90); assert.deepEqual(d.m.walls[4].y2, 0); assert.equal(d.m.walls[4].x2, -2000); assert.equal(d.m.items[0].rot, 90); assert.deepEqual([d.m.items[0].x, d.m.items[0].y], [1000, 3000]);
  assert.equal(F.drej(m, new Set(["i:sofa"]), [7000, 3000], 30).m.items[0].rot, 30); assert.throws(() => F.drej(m, new Set(["i:sofa"]), [0, 0], 0));
  const s = F.spejl(m, new Set(["w4", "i:sofa"]), [5000, 0], [5000, 1000]); assert.equal(s.m.walls.length, 6); const w = s.m.walls[5]; assert.equal(w.x1, 6000); assert.equal(wallGeom(w).len, 6000); assert.equal(w.openings[0].hs, true); assert.equal(s.m.items[2].x, 3000); const t = F.spejl(m, new Set(["i:sofa"]), [0, 0], [1000, 0], { kopi: false }); assert.equal(t.m.items[0].y, -3000); assert.equal(t.m.items[0].rot, 180);
});
test("stræk: huset bliver længere, vinduer og møbler uden for rammen bliver stående", () => {
  const m = hus(), P = V.firkant([8500, -500], [10500, 6500]), r = F.straek(m, P, 1500, 0); assert.deepEqual(ender(r.m.walls[1]), [11500, 0, 11500, 6000]); assert.deepEqual(ender(r.m.walls[0]), [0, 0, 11500, 0]); assert.deepEqual(ender(r.m.walls[2]), [11500, 6000, 0, 6000]); assert.equal(r.m.walls[0].openings[0].pos, 7000); assert.equal(r.m.items[0].x, 7000);
  assert.throws(() => F.straek(m, P, 0, 1000), /skæv/); assert.throws(() => F.straek(m, P, -9900, 0)); assert.throws(() => F.straek(m, V.firkant([20000, 0], [21000, 100]), 100, 0), /ingen vægender/);
  assert.equal(F.straek(m, V.firkant([6000, -500], [10500, 6500]), 1000, 0).m.walls[0].openings[0].pos, 8000);
});
test("parallel og gør ens", () => {
  const m = hus(); assert.equal(F.parallel(m, new Set(["w4"]), 1200, 0).m.walls.length, 7); m.walls[4].thickness = 150; m.walls.push(vaeg(7000, 0, 7000, 6000, "int")); assert.equal(F.ens(m, "w4", new Set(["w5"])).m.walls[5].thickness, 150); assert.throws(() => F.ens(m, "w0", new Set(["w5"])), /Yder/);
});
