import { test } from "node:test";
import assert from "node:assert/strict";
import { W, H, applyOps, emptyScene, objectAt, objectBounds, resolve } from "../sketch.js";
import { LIB, LIB_NAMES, PLURAL, colorWord, expandLib, libFind, libFindPlural, mainParts, place, quickColor, quickCopy, quickDraw, quickOrder } from "../sketch-lib.js";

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
  for (const t of ["tegn en bil der kører", "tegn en rød bil med striber", "tegn en drage", "tegn et træ ved siden af slottet", "tegn to drager"]) assert.equal(quickDraw(t, sc), null, t);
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

test("flertal, kopi og lag uden AI", () => {
  for (const k of LIB_NAMES) assert.ok(PLURAL[k]?.length, `${k} har flertal`);
  assert.equal(libFindPlural("træer"), "træ"); assert.equal(libFindPlural("snemænd"), "snemand");
  let sc = emptyScene();
  let q = quickDraw("Tegn tre træer.", sc); sc = run(sc, q);
  assert.deepEqual(Object.keys(sc.objects), ["træ", "træ2", "træ3"]);
  const xs = Object.values(sc.objects).map((f) => f.x); assert.ok(xs[0] < xs[1] && xs[1] < xs[2], "på række");
  const ys = Object.values(sc.objects).map((f) => f.y + f.h); assert.ok(Math.max(...ys) - Math.min(...ys) < 1, "på samme jord");
  q = quickDraw("tegn fem gule stjerner på himlen", sc); sc = run(sc, q);
  assert.equal(Object.keys(sc.objects).filter((n) => n.startsWith("stjerne")).length, 5);
  assert.ok(Object.keys(sc.objects).filter((n) => n.startsWith("stjerne")).every((n) => sc.objects[n].y < H * 0.4));
  q = quickDraw("tegn 30 katte", sc); assert.equal(q.ops.objects.length, 10, "højst 10");
  for (const o of q.ops.objects) assert.ok(o.box[0] >= 0 && o.box[0] + o.box[2] <= W + 1, "rækken er på lærredet");
  // kopi: ved siden af, uden at ramme de andre
  q = quickCopy("kopiér træet", sc); sc = run(sc, q);
  assert.equal(q.name, "træ4"); const c = sc.objects.træ4, o = sc.objects.træ;
  assert.equal(c.w, o.w); assert.equal(c.y, o.y);
  for (const n of ["træ", "træ2", "træ3"]) { const f = sc.objects[n]; assert.ok(c.x + c.w <= f.x + 1 || c.x >= f.x + f.w - 1, `kopien rammer ikke ${n}`); }
  assert.equal(sc.shapes.filter((x) => x.group === "træ4").length, LIB.træ.parts.length);
  assert.equal(quickCopy("lav en til", sc).ops.objects[0].name, "træ5");
  // forrest / bagerst
  q = quickOrder("læg træet bagerst", sc); sc = run(sc, q);
  assert.equal(sc.shapes[0].group, "træ");
  sc = run(sc, quickOrder("læg den forrest", sc));
  assert.equal(sc.shapes.at(-1).group, "træ");
  assert.equal(quickOrder("læg en sol", sc), null);
});

test("flere ting på én gang: det hele, de valgte, farve og gruppér", async () => {
  const m = await import("../sketch.js");
  assert.ok(LIB_NAMES.length >= 31);
  for (const k of ["fugl", "sommerfugl", "ballon", "slot", "lastbil", "bus", "palme", "busk", "hegn", "stol"]) assert.ok(PLURAL[k], k);
  let sc = emptyScene();
  for (const t of ["tegn et hus", "tegn et træ ved siden af huset", "tegn en lille sol på himlen"]) sc = run(sc, quickDraw(t, sc));
  const before = Object.fromEntries(Object.entries(sc.objects).map(([n, f]) => [n, { ...f }]));
  // flyt det hele: alle flytter lige meget
  let q = m.quickOps("Flyt det hele til venstre.", sc), r = m.applyOps(sc, q.ops).scene;
  for (const n of Object.keys(before)) assert.ok(Math.abs(r.objects[n].x - before[n].x + 90) < 0.01, n);
  // gør dem større: kun de valgte, og afstanden mellem dem vokser med
  const sel = { ...sc, sel: ["hus", "træ"] };
  q = m.quickOps("gør dem større", sel); r = m.applyOps(sel, q.ops).scene;
  assert.deepEqual(q.ops.transform.map((t) => t.name), ["hus", "træ"]);
  assert.equal(r.objects.sol.w, before.sol.w, "solen er ikke valgt");
  const gap0 = before.træ.x - (before.hus.x + before.hus.w), gap1 = r.objects.træ.x - (r.objects.hus.x + r.objects.hus.w);
  assert.ok(Math.abs(gap1 - gap0 * 1.3) < 1, `afstanden skalerer med: ${gap0} → ${gap1}`);
  assert.ok(Math.abs(r.objects.hus.w - before.hus.w * 1.3) < 0.5);
  // "den" med flere valgt = de valgte
  assert.equal(m.quickOps("drej den 90 grader", sel).ops.transform.length, 2);
  // slet de valgte
  assert.deepEqual(m.quickOps("slet dem", sel).ops, { remove: ["hus", "træ"] });
  // farv det hele / dem
  assert.ok(quickColor("farv det hele blåt", sc).ops.update.length >= 3);
  // gruppér: samme billede, én ting
  q = m.quickGroup("gruppér huset og træet", sc); assert.deepEqual(q.ops.merge.names, ["hus", "træ"]);
  const flat0 = resolve(sc);
  r = m.applyOps(sc, q.ops).scene;
  assert.deepEqual(Object.keys(r.objects).sort(), ["gruppe", "sol"]); assert.equal(r.last, "gruppe");
  const flat1 = resolve(r);
  flat0.forEach((a, i) => { const b = flat1[i]; for (const k of ["x", "y", "w", "h", "cx", "cy", "r"]) if (a[k] != null) assert.ok(Math.abs(a[k] - b[k]) < 0.01, `${a.id}.${k}`); });
  assert.deepEqual(m.quickOps("flyt gruppen til højre", r).ops, { transform: [{ name: "gruppe", dx: 90, dy: 0 }] });
  assert.equal(m.quickGroup("gruppér dem", { ...sc, sel: ["hus", "sol"] }).ops.merge.names.length, 2);
  assert.equal(m.quickGroup("gruppér huset", sc), null);
  assert.ok(m.describe({ ...sc, sel: ["hus", "træ"] }).includes("[VALGT]"));
});
