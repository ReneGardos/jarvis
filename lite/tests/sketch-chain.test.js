import { test } from "node:test";
import assert from "node:assert/strict";
import * as m from "../sketch.js";
import { quickColor, quickCopy, quickDraw, quickOrder } from "../sketch-lib.js";
import { quickBack } from "../sketch-back.js";
import { liveParts, moveScene, quickDrawMove, quickMove } from "../sketch-move.js";
import { quickChain } from "../sketch-chain.js";

const run = (t, sc) => quickBack(t) || quickMove(t, sc) || quickDrawMove(t, sc) || m.quickGroup(t, sc) || m.quickSplit(t, sc) || m.quickOps(t, sc) || quickColor(t, sc) || quickCopy(t, sc) || quickOrder(t, sc) || quickDraw(t, sc);
const go = (t, sc = m.emptyScene()) => quickChain(t, sc, run);
const names = (r) => r && Object.keys(r.scene.objects).join(" ");

test("flere ønsker i én sætning", () => {
  for (const [t, want, back] of [["Tegn et hus, et træ og en sol.", "hus træ sol"], ["tegn en strand med en palme og en båd", "palme båd", "strand"], ["Jarvis, kan du tegne et hus og en rød bil", "hus bil"],
    ["tegn to træer og tre fugle på himlen", "træ træ2 fugl fugl2 fugl3"], ["sæt himmel og græs, tegn et hus og en hund", "hus hund", "dag"], ["tegn et hus. Tegn en kat.", "hus kat"], ["tegn en mand med en hund", "menneske hund"]]) {
    const r = go(t); assert.equal(names(r), want, t); assert.equal(r.scene.back, back, t);
  }
  let r = go("tegn et hus og gør det rødt og flyt det til venstre"); assert.equal(r.scene.shapes.find((s) => s.id === "mur").fill, "#e53935");
  r = go("tegn en bil, en sol og en fugl, og få solen til at stå op og bilen til at køre");
  assert.deepEqual(r.scene.acts.map((a) => a.name + a.act), ["solop", "bilkør"]);
  r = go("tegn en bil og en sol, bilen kører og solen står op"); assert.deepEqual(r.scene.acts.map((a) => a.name + a.act).sort(), ["bilkør", "solop"]); assert.equal(r.moved, true);
  r = go("tegn et hus og et træ ved siden af"); const { hus, træ } = r.scene.objects; assert.ok(træ.x >= hus.x + hus.w || træ.x + træ.w <= hus.x);
  // forstås ét led ikke, røres intet
  for (const t of ["tegn et hus med en rød dør", "tegn en raket med røde finner", "tegn et hus og en drage", "tegn en drage og et hus", "tegn et hus", "hvad er klokken og hvad er vejret", "et hus og et træ", "giv den røde finner og en flamme"]) assert.equal(go(t), null, t);
});

test("mange store ting på én gang kan stå ved siden af hinanden", () => {
  for (const t of ["tegn et hus, en bil, et slot, et træ og en sol", "tegn et hus, en hund, en kat og en sky"]) {
    const o = go(t).scene.objects, low = Object.entries(o).filter(([n]) => n !== "sol" && n !== "sky"), b = low.map(([, x]) => x.y + x.h);
    assert.ok(Math.max(...b) - Math.min(...b) < 2 && b[0] > m.H * 0.8, `${t}: alle står på jorden`); assert.ok((o.sol || o.sky).y < m.H * 0.35, "på himlen");
    low.map(([, x]) => x).sort((p, q) => p.x - q.x).forEach((x, i, l) => assert.ok(!i || x.x >= l[i - 1].x + l[i - 1].w - 1, `${t}: overlapper ikke`));
  }
  const r = go("tegn et hus, en bil, et slot, et træ og en lastbil"), f = Object.values(r.scene.objects).sort((a, b) => a.x - b.x);
  assert.equal(f.length, 5); f.forEach((x, i) => { assert.ok(x.x >= 0 && x.x + x.w <= m.W + 1); if (i) assert.ok(x.x >= f[i - 1].x + f[i - 1].w - 1, "overlapper ikke"); });
});

test("hjul drejer, vinger slår, og ben går – og er på plads i begyndelsen og slutningen", () => {
  const move = (t) => go(t).scene;
  const car = move("tegn en bil, bilen kører"), at = (sc, t) => m.resolve(moveScene(sc, t));
  const spoke = (t) => { const s = at(car, t).find((x) => x.id === "fælg1_ege0"), hub = at(car, t).find((x) => x.id === "fælg1"); const [a, b] = s.points; return { a: Math.atan2(b[1] - a[1], b[0] - a[0]), len: Math.hypot(b[0] - a[0], b[1] - a[1]), hub: Math.hypot((a[0] + b[0]) / 2 - hub.cx, (a[1] + b[1]) / 2 - hub.cy), r: hub.r }; };
  const s0 = spoke(0.3), s1 = spoke(0.45); assert.ok(Math.abs(s0.a - s1.a) > 0.1, "drejer"); assert.ok(Math.abs(s0.len - s1.len) < 0.5 && Math.abs(s0.len - s0.r * 1.8) < 0.5, "hjulet er rundt"); assert.ok(s0.hub < 0.01);
  const bird = move("tegn en fugl, fuglen flyver"), wing = (t) => moveScene(bird, t).shapes.find((s) => s.id === "vinge").points[1][1];
  assert.ok(Math.abs(wing(0) - bird.shapes.find((s) => s.id === "vinge").points[1][1]) < 0.01); assert.ok(wing(0.25) > 54, "vingen slår nedad");
  const dog = move("tegn en hund, hunden går"), leg = (t) => moveScene(dog, t).shapes.find((s) => s.id === "ben1").points; assert.deepEqual(leg(0.25)[0], [26, 66]); assert.ok(Math.abs(leg(0.25)[3][0] - 26) > 3);
  assert.equal(liveParts(car.shapes, { act: "hop", name: "bil" }, car.objects.bil, 0.3), car.shapes);
});
