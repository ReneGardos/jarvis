import { test } from "node:test";
import assert from "node:assert/strict";
import { W, H, applyOps, emptyScene, objectAt, objectBounds, resolve } from "../sketch.js";
import { LIB, LIB_NAMES, colorWord, expandLib, libFind, mainParts, place, quickColor, quickDraw } from "../sketch-lib.js";

const run = (sc, q) => ({ ...applyOps(sc, q.ops).scene, last: q.name });

test("biblioteket: alle ting har gyldige dele inde i rammen", () => {
  assert.ok(LIB_NAMES.length >= 20);
  for (const [k, t] of Object.entries(LIB)) {
    const sc = applyOps(emptyScene(), { objects: [{ name: k, box: [100, 100, ...t.size] }], add: t.parts.map((p) => ({ ...p, group: k })) }).scene;
    assert.equal(sc.shapes.length, t.parts.length, `${k}: alle dele kom med`);
    for (const id of t.main) assert.ok(t.parts.some((p) => p.id === id), `${k}: main-delen ${id} findes`);
    const b = objectBounds(sc, k);
    assert.ok(b.x0 >= 100 - t.size[0] * 0.05 && b.x1 <= 100 + t.size[0] * 1.05 && b.y0 >= 100 - t.size[1] * 0.05 && b.y1 <= 100 + t.size[1] * 1.05, `${k} holder sig i rammen: ${JSON.stringify(b)}`);
    for (const w of t.words) assert.equal(libFind(w), k);
  }
});

test("farveord på dansk", () => {
  assert.equal(colorWord("rød"), "#e53935"); assert.equal(colorWord("røde"), "#e53935"); assert.equal(colorWord("blåt"), "#1e88e5");
  assert.equal(colorWord("grønne"), "#43a047"); assert.equal(colorWord("gyldne"), "#d4af37"); assert.equal(colorWord("lyseblå"), "#81d4fa"); assert.equal(colorWord("hus"), "");
});

test("tegn færdige ting uden AI: størrelse, farve og sted", () => {
  let sc = emptyScene();
  let q = quickDraw("Tegn et hus.", sc); assert.ok(q); sc = run(sc, q);
  assert.equal(q.ops.title, "Hus"); const hus = sc.objects.hus; assert.ok(hus.y + hus.h > H * 0.8, "huset står på jorden");
  q = quickDraw("sæt et træ ved siden af huset", sc); sc = run(sc, q);
  const tr = sc.objects.træ; assert.ok(tr.x >= hus.x + hus.w, "træet står til højre for huset"); assert.ok(Math.abs(tr.y + tr.h - (hus.y + hus.h)) < 1, "på samme jord");
  q = quickDraw("tilføj en lille gul sol på himlen", sc); sc = run(sc, q);
  assert.ok(sc.objects.sol.y < H * 0.3 && sc.objects.sol.w === 120, "lille sol oppe på himlen");
  assert.equal(sc.shapes.find((s) => s.id === "kerne").fill, "#fdd835");
  q = quickDraw("tegn en rød bil til venstre", sc); sc = run(sc, q);
  assert.ok(sc.objects.bil.x + sc.objects.bil.w / 2 < W * 0.45); assert.equal(sc.shapes.find((s) => s.id === "krop" && s.group === "bil").fill, "#e53935");
  q = quickDraw("tegn et træ til højre", sc); sc = run(sc, q);
  assert.ok(sc.objects.træ2, "andet træ får sit eget navn"); assert.ok(sc.shapes.some((s) => s.id === "stamme2" && s.group === "træ2"));
  q = quickDraw("tegn en kæmpe stjerne", sc); assert.equal(q.ops.objects[0].box[2], 360);
  for (const t of ["tegn en bil der kører", "tegn en rød bil med striber", "tegn en drage", "tegn et træ ved siden af slottet", "tegn to træer"]) assert.equal(quickDraw(t, sc), null, t);
});

test("farv en ting uden AI", () => {
  let sc = emptyScene();
  sc = run(sc, quickDraw("tegn et hus", sc)); sc = run(sc, quickDraw("tegn en bil", sc));
  let q = quickColor("gør huset blåt", sc); assert.deepEqual(q.ops.update, [{ id: "mur", fill: "#1e88e5" }]);
  q = quickColor("farv den grøn", sc); assert.deepEqual(q.ops.update.map((u) => u.id).sort(), ["kabine", "krop"], "den = bilen (sidste)");
  assert.equal(quickColor("gør huset større", sc), null);
  // ting tegnet af AI'en: den største dels farve skifter
  const ai = applyOps(emptyScene(), { objects: [{ name: "drage", box: [0, 0, 300, 300] }], add: [
    { group: "drage", id: "krop", kind: "rect", x: 0, y: 0, w: 100, h: 60, fill: "#43a047" }, { group: "drage", id: "hale", kind: "rect", x: 80, y: 60, w: 20, h: 40, fill: "#43a047" },
    { group: "drage", id: "øje", kind: "circle", cx: 20, cy: 20, r: 3, fill: "#ffffff" }] }).scene;
  assert.deepEqual(mainParts(ai, "drage").sort(), ["hale", "krop"]);
});

test("AI'en kan bruge biblioteket med lib", () => {
  const sc = run(emptyScene(), quickDraw("tegn et hus", emptyScene()));
  const ops = expandLib({ title: "Bil", lib: [{ kind: "bil", name: "bil", box: [10, 420, 360, 170], color: "#1e88e5" }, { kind: "hus" }, { kind: "drage" }] }, sc);
  assert.equal(ops.lib, undefined);
  assert.deepEqual(ops.objects.map((o) => o.name), ["bil", "hus2"]);
  const out = applyOps(sc, ops).scene;
  assert.equal(out.shapes.find((s) => s.id === "krop" && s.group === "bil").fill, "#1e88e5");
  assert.ok(out.shapes.some((s) => s.id === "mur2" && s.group === "hus2"));
});

test("tryk: find tingen under fingeren og dens ramme", () => {
  let sc = emptyScene(); sc = run(sc, quickDraw("tegn et hus i midten", sc));
  const f = sc.objects.hus, b = objectBounds(sc, "hus");
  assert.equal(objectAt(sc, f.x + f.w / 2, f.y + f.h * 0.7), "hus");
  assert.equal(objectAt(sc, 5, 5), "");
  assert.ok(Math.abs(b.w - f.w) < 2 && Math.abs(b.h - f.h) < 10);
  assert.ok(place(sc, 100, 100, "over huset").y + 100 <= f.y);
});
