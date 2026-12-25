import test from "node:test";
import assert from "node:assert/strict";
import * as F from "../form3d.js";
import * as O from "../form3d-ord.js";
import { FORMS, formName, formOf } from "../form3d-lib.js";
import { boardIntent, emptyBoard, newPanel, wantsBoard, cleanPlan } from "../bord.js";
import { applyOps, curve, emptyScene, noLetters, outline } from "../sketch.js";
import { expandLib } from "../sketch-lib.js";
import { triCount } from "../print3d-geo.js";
const mesh = (parts, o = {}) => F.meshForm({ parts: F.cleanForm(parts) }, { res: 60, ...o });
const near = (a, b, tol) => assert.ok(Math.abs(a - b) <= tol, `${a} ≈ ${b}`);

test("nettet er lukket, og mål og rumfang passer", () => {
  let m = mesh([{ type: "box", size: [20, 20, 20] }]), c = F.checkForm(m); near(c.cm3, 8, 0.05); assert.deepEqual(c.size, [20, 20, 20]); assert.equal(c.open, 0); assert.equal(c.pieces, 1);
  c = F.checkForm(mesh([{ type: "cyl", r: 10, h: 20 }])); near(c.cm3, Math.PI * 2, 0.06); assert.equal(c.open, 0);
  c = F.checkForm(mesh([{ type: "box", size: [40, 20, 4] }, { type: "cyl", r: 5, h: 10, cut: true }])); near(c.cm3, 3.2 - (Math.PI * 25 * 4) / 1000, 0.05); assert.equal(c.open, 0);
  c = F.checkForm(mesh([{ type: "ball", r: 10 }, { type: "ball", r: 10, at: [8, 0, 0] }])); assert.equal(c.pieces, 1, "overlap bliver ét legeme"); assert.equal(c.open, 0);
  assert.equal(F.checkForm(mesh([{ type: "box", size: [10, 10, 10] }, { type: "box", size: [10, 10, 10], at: [30, 0, 0] }])).pieces, 2);
  assert.equal(F.meshForm({ parts: [] }), null); assert.ok(mesh([{ type: "ball", r: 10 }]).flat, "kuglen får en flad bund at stå på");
});
test("hver færdig model er ét lukket stykke, og alle dele er brugbare", () => {
  for (const k of Object.keys(FORMS)) { const s = formOf(k); s.parts = F.cleanForm(s.parts); assert.equal(s.parts.length, FORMS[k].parts.length, k); const c = F.checkForm(F.meshForm(s, { res: 90 })); assert.equal(c.open, 0, k); assert.equal(c.pieces, s.pieces || 1, k); assert.ok(c.fits, k); }
});
test("hvad er en 3D-model, og hvad er en tegning?", () => {
  for (const [t, name, rest] of [["lav en 3D-model af en raket", "raket", ""], ["tegn en raket i 3D", "raket", ""], ["lav en rød 3D-figur af en hund med hat på", "hund", "med hat på"], ["lav en telefonholder jeg kan printe", "telefonholder", ""], ["lav en model som jeg kan 3d-printe af en dinosaur", "dinosaur", ""], ["3D-print en vase på 20 cm", "vase", ""], ["lav en 3D-model af en drage der spyr ild", "", ""], ["lav et beslag til min cykel", "", ""]]) { const w = O.wantsForm(t); assert.ok(w, t); assert.equal(w.name, name, t); assert.equal(w.rest, rest, t); }
  for (const t of ["tegn en raket", "lav en bil", "lav en reol på 80 gange 30 gange 200", "lav grafen om til 3d", "tegn et hus på 120 kvadratmeter", "print dokumentet", "lav en flyer", "lav en 3D graf", "lav en liste", "lav et brev", "lav en side"]) assert.equal(O.wantsForm(t), null, t);
  assert.equal(formName("raketten"), "raket"); assert.equal(formName("bamsen"), "bjørn"); assert.equal(formName("graf"), "");
  assert.ok(wantsBoard("lav en telefonholder, jeg kan printe")); assert.equal(boardIntent("lav en 3d-model af en drage", emptyBoard())[0].kind, "model");
});
test("mål, der bliver sagt, passer på den færdige model", () => {
  const f = (t) => O.formFromWords(O.wantsForm(t)), size = (s) => F.checkForm(F.meshForm(s, { res: 110 })).size;
  near(size(f("lav en 3d-model af en raket på 15 cm"))[2], 150, 2.5); near(size(f("lav en 3d-model af en hund 12 cm høj"))[2], 120, 3);
  const s = f("lav en æske på 80 gange 60 gange 40 mm"); assert.deepEqual(s.box, [80, 60, 40]); assert.equal(F.checkForm(F.meshForm(s, { res: 110 })).pieces, 2); assert.equal(s.navn, "Æske");
  // låget passer ned i æsken med luft
  const ind = s.parts[1].size[0], låg = s.parts[3].size[0]; near(ind - låg, 0.6, 0.01);
});
test("ret modellen med ord – uden AI", () => {
  const r = O.formFromWords(O.wantsForm("lav en 3d-model af en raket")), e = (t) => O.editForm(r, t);
  near(O.dimsOf(e("gør den 12 cm høj").spec)[2], 120, 0.5); near(O.dimsOf(e("gør den 2 cm højere").spec)[2], O.dimsOf(r)[2] + 20, 0.5); near(O.dimsOf(e("20% mindre").spec)[2], O.dimsOf(r)[2] * 0.8, 0.5);
  assert.ok(e("gør finnerne sorte").spec.parts.filter((p) => p.name === "finne").every((p) => p.color === "#2a2e33")); assert.ok(e("gør den blå").spec.parts.find((p) => p.name === "krop").color === "#2f7fd0"); assert.ok(!e("fjern antennen").spec.parts.some((p) => /antenne/.test(p.name)));
  for (const t of ["sæt en fod på", "giv den en øsken til nøglering"]) { const c = F.checkForm(F.meshForm(e(t).spec, { res: 100 })); assert.equal(c.pieces, 1, t); assert.equal(c.open, 0, t); }
  assert.equal(e("skriv René på foden").spec.parts.at(-1).text, "René"); assert.equal(O.textIn("lav en nøglering med mit navn René"), "René"); near(O.dimsOf(e("læg den på siden").spec)[0], O.dimsOf(r)[2], 0.5);
  for (const t of ["sæt tre motorer på", "tegn en bil", "hvad er klokken", "lav en graf med a 1 og b 2"]) assert.equal(e(t), null, t);
});
test("AI'ens dele: svævende dele hæftes på, bogstaver ingen har bedt om ryger ud, og rettelser rammer den rigtige del", () => {
  const raw = JSON.stringify({ navn: "Fugl", parts: [{ type: "ball", size: [30, 40, 30], at: [0, 0, 20], name: "krop" }, { type: "ball", r: 4, at: [0, -28, 20], name: "næb" }, { type: "text", text: "FUGL", at: [0, 0, 40] }, { type: "ukendt" }, { type: "box", size: ["x", 4, 4], at: [0, 0, 4] }] });
  const r = O.parseForm(raw, null, "en fugl"); assert.deepEqual(r.spec.parts.map((p) => p.type), ["ball", "ball", "box"]); assert.equal(F.checkForm(F.meshForm(r.spec, { res: 70 })).pieces, 2); const a = F.attach(r.spec); assert.deepEqual(a.moved, ["næb"]); assert.equal(F.checkForm(F.meshForm({ parts: a.parts }, { res: 70 })).pieces, 1);
  assert.ok(O.parseForm(raw, null, "en fugl hvor der står FUGL").spec.parts.some((p) => p.type === "text"));
  const u = O.parseForm(JSON.stringify({ update: [{ i: 1, color: "#ff0000" }], add: [{ type: "ball", r: 2, at: [5, -15, 26], name: "øje", mirror: "x" }], remove: [2], svar: "Klar" }), r.spec, "x"); assert.equal(u.spec.parts[1].color, "#ff0000"); assert.equal(u.spec.parts.length, 3); assert.equal(u.spec.parts[0], r.spec.parts[0]); assert.equal(O.parseForm("{}", r.spec), null); assert.equal(O.parseForm("snak", r.spec), null);
  assert.equal(O.partialForm('{"navn":"x","parts":[{"type":"ball","r":4},{"type":"bo').length, 1); assert.match(O.formPrompt(null, "en drage")[0].content, /IKKE bogstaver/); assert.match(O.formPrompt(r.spec, "større næb")[1].content, /1\. næb/);
  assert.equal(cleanPlan({ do: [{ op: "new", kind: "model", title: "Drage", said: "en drage" }] }, emptyBoard()).do[0].said, "en drage");
});
test("fil til printeren: 3MF i mm med farver, og hvem der menes med “print den”", () => {
  const m = mesh([{ type: "box", size: [10, 10, 10], color: "#ff0000" }, { type: "ball", r: 4, at: [0, 0, 7], color: "#00ff00" }], { res: 30 }), x = F.threeMF(m, "A & B")[2].data; assert.match(x, /unit="millimeter"/); assert.match(x, /A &amp; B/); assert.match(x, /#FF0000FF/); assert.equal((x.match(/<triangle /g) || []).length, m.tri.length / 3); assert.equal(triCount(F.loose(m)), m.tri.length / 3);
  const b = newPanel(emptyBoard(), { kind: "model", title: "Raket", form: formOf("raket") }).board; assert.deepEqual(boardIntent("print den", b), [{ op: "export", id: "p1", as: "3mf" }]); assert.deepEqual(boardIntent("gem som stl", b), [{ op: "export", id: "p1", as: "stl" }]); assert.equal(boardIntent("print den", emptyBoard()), null);
});
test("tegningen bliver til en rigtig model", () => {
  const ny = (kinds) => applyOps(emptyScene(), expandLib({ lib: kinds.map((k, i) => ({ kind: k, name: k, box: [100 + i * 300, 200, 200, 300] })) }, emptyScene())).scene;
  const s = O.formFromScene(ny(["raket"])); assert.equal(s.kind, "raket"); const to = O.formFromScene(ny(["hus", "træ"])); assert.equal(F.checkForm(F.meshForm(to, { res: 110 })).pieces, 1, "står på samme plade"); assert.equal(O.formFromScene(applyOps(emptyScene(), { add: [{ kind: "rect", x: 1, y: 1, w: 9, h: 9 }] }).scene), null);
  const b = newPanel(emptyBoard(), { kind: "tegning", title: "raket", scene: ny(["raket"]) }).board; assert.deepEqual(boardIntent("lav den om til 3D", b), [{ op: "form", id: "p1" }]);
});
test("tegning: bløde kurver, og ingen bogstaver uden at være bedt om det", () => {
  const p = { kind: "polygon", points: [[0, 0], [100, 0], [100, 100], [0, 100]] }; assert.equal(outline(p).length, 4); assert.ok(outline({ ...p, smooth: true }).length > 20); assert.equal(curve([[0, 0], [1, 1]]).length, 2);
  const ops = { add: [{ kind: "text", text: "HUND" }, { kind: "rect", id: "a" }], update: [{ id: "a", text: "x" }] }; assert.deepEqual(noLetters(ops, "tegn en hund"), { add: [{ kind: "rect", id: "a" }], update: [] }); assert.equal(noLetters(ops, "tegn et skilt hvor der står HUND"), ops); assert.equal(noLetters(ops, "skriv navnet på hunden"), ops); assert.equal(noLetters(null, "x"), null);
});
