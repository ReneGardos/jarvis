import { test } from "node:test";
import assert from "node:assert/strict";
import * as m from "../sketch.js";
import { quickDraw } from "../sketch-lib.js";
import { MOVES, moveFrame, moveScene, quickDrawMove, quickMove } from "../sketch-move.js";

const draw = (...ts) => ts.reduce((sc, t) => { const q = quickDraw(t, sc); return { ...m.applyOps(sc, q.ops).scene, last: q.name }; }, m.emptyScene());
const acts = (t, sc) => quickMove(t, sc)?.ops.acts.map((a) => `${a.name}:${a.act}${a.dir ? (a.dir < 0 ? "<" : ">") : ""}${a.laps > 1 ? "x2" : ""}`).join(" ") ?? null;

test("bevægelse: det René siger", () => {
  assert.deepEqual(Object.keys(MOVES), m.ACT_NAMES);
  const sc = draw("tegn en bil", "tegn en raket til højre", "tegn en sol", "tegn tre fugle", "tegn en båd");
  for (const [t, want] of [["Få bilen til at køre.", "bil:kør"], ["bilen kører mod venstre", "bil:kør<"], ["lad raketten lette", "raket:let"], ["få raketten til at flyve", "raket:let"],
    ["solen står op", "sol:op"], ["solen går ned", "sol:ned"], ["få fuglene til at flyve", "fugl:flyv fugl2:flyv fugl3:flyv"], ["få skibet til at sejle", "båd:sejl"],
    ["bilen kører og solen står op", "bil:kør sol:op"], ["få bilen til at køre hurtigt", "bil:kørx2"], ["få den til at hoppe op og ned", "båd:hop"], ["den skal snurre rundt", "båd:snur"],
    ["bilen hopper op og ned og solen snurrer rundt", "bil:hop sol:snur"]]) assert.equal(acts(t, sc), want, t);
  assert.equal(quickMove("få det hele til at danse", sc).ops.acts.length, 7);
  assert.equal(quickMove("få bilen til at køre langsomt", sc).ops.seconds, 12);
  for (const t of ["få bilen til at eksplodere", "gør bilen rød", "bilen kører og eksploderer", "tegn en bil", "gør bilen større", "flyt bilen til venstre", "få dragen til at flyve", "stop bilen"]) assert.equal(quickMove(t, sc), null, t);
});

test("bevægelse: gemmes på tingen, afløses, stoppes og følger med tingen ud", () => {
  let sc = draw("tegn en bil", "tegn en sol");
  sc = m.applyOps(sc, quickMove("bilen kører og solen står op", sc).ops).scene; assert.equal(sc.acts.length, 2);
  sc = m.applyOps(sc, quickMove("få bilen til at hoppe", sc).ops).scene; assert.deepEqual(sc.acts.map((a) => a.act).sort(), ["hop", "op"]);
  sc = m.applyOps(sc, quickMove("stop bilen", sc).ops).scene; assert.deepEqual(sc.acts.map((a) => a.name), ["sol"]);
  assert.equal(m.applyOps(sc, { remove: ["sol"] }).scene.acts, undefined);
  assert.equal(m.applyOps(sc, quickMove("stop bevægelserne", sc).ops).scene.acts, undefined);
  assert.equal(m.applyOps(sc, { acts: [{ name: "bil", act: "eksplodér" }] }).scene.acts.length, 1, "ukendt bevægelse ignoreres");
});

test("bevægelse: kører i ring uden hop, vender den rigtige vej og flytter hele tingen", () => {
  const f = { x: 300, y: 400, w: 200, h: 100, rot: 0, flip: false };
  for (const act of m.ACT_NAMES.filter((a) => !["let", "land", "op", "ned", "fald", "blink"].includes(a))) for (const laps of [1, 2]) {
    const a = moveFrame(f, { act, laps }, 0, "bil", 2), b = moveFrame(f, { act, laps }, 1, "bil", 2);
    assert.ok(Math.abs(a.x - f.x) < 0.01 && Math.abs(a.y - f.y) < 0.01, `${act}: starter, hvor den står`);
    assert.ok(Math.abs(a.x - b.x) < 0.01 && Math.abs(a.y - b.y) < 0.01 && Math.abs((a.rot - b.rot) % 360) < 0.01, `${act}: slutter samme sted`);
  }
  assert.ok(moveFrame(f, { act: "kør" }, 0.1, "bil").x > f.x); assert.equal(moveFrame(f, { act: "kør" }, 0.1, "bil").flip, false);
  const l = moveFrame(f, { act: "kør", dir: -1 }, 0.1, "bil"); assert.ok(l.x < f.x && l.flip, "mod venstre: vendt");
  assert.ok(moveFrame(f, { act: "gå" }, 0.1, "hund").x < f.x, "hunden kigger mod venstre og går den vej");
  assert.ok(moveFrame(f, { act: "let" }, 0.99).y + f.h < 0, "raketten er væk til sidst"); assert.ok(moveFrame(f, { act: "op" }, 0).y > m.H);
  assert.ok(Math.abs(moveFrame(f, { act: "op" }, 0.9).y - f.y) < 0.01); assert.ok(Math.abs(moveFrame(f, { act: "fald" }, 0.9).y - f.y) < 0.01);
  let sc = draw("tegn en bil"); sc = m.applyOps(sc, quickMove("bilen kører", sc).ops).scene;
  const a = m.resolve(sc), b = m.resolve(moveScene(sc, 0.5)), rect = (l2, id) => l2.find((s) => s.id === id);
  const d = rect(b, "krop").x - rect(a, "krop").x; assert.ok(d > 20 && Math.abs(rect(b, "hjul1").cx - rect(a, "hjul1").cx - d) < 0.01, "hjulene følger med");
  assert.ok([...m.frameAt(m.view(moveScene(sc, 0)), 0).values()].every((x) => x.alpha === 1), "synlig fra start");
  sc = m.applyOps(sc, quickMove("få bilen til at blinke", sc).ops).scene;
  const al = (t) => m.frameAt(m.view(moveScene(sc, t)), t).get("krop").alpha; assert.ok(al(0) > 0.95 && al(0.75) < 0.5);
});

test("solen står op bag horisonten, og en fugl til venstre er i luften", () => {
  let sc = draw("tegn en sol", "tegn en bil"); sc = m.applyOps(sc, { back: "dag", ...quickMove("solen står op", sc).ops }).scene;
  const f = moveScene(sc, 0); assert.deepEqual(f.behind, ["sol"]); assert.ok(f.objects.sol.y >= f.horizon && f.horizon < m.H);
  const b = draw("tegn en fugl til venstre").objects.fugl; assert.ok(b.y + b.h < m.H * 0.6 && b.x < m.W * 0.4, JSON.stringify(b));
  const bil = draw("tegn en bil til venstre").objects.bil; assert.ok(bil.y + bil.h > m.H * 0.8, "bilen står stadig på jorden");
});

test("tegn og sæt i gang i samme sætning", () => {
  const q = quickDrawMove("Tegn en blå bil der kører.", m.emptyScene()), sc = m.applyOps(m.emptyScene(), q.ops).scene;
  assert.equal(sc.acts[0].act, "kør"); assert.equal(sc.shapes.find((s) => s.id === "krop").fill, "#1e88e5");
  assert.equal(quickDrawMove("tegn tre fugle der flyver mod venstre", m.emptyScene()).ops.acts.length, 3);
  assert.equal(quickDrawMove("tegn en bil der brænder", m.emptyScene()), null);
});
