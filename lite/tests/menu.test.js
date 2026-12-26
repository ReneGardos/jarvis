import { test } from "node:test";
import assert from "node:assert/strict";
import { pinTeknik, applyLayout, moveTool, hideTool, showTool, makeShortcut, DOCK_CHOICES } from "../menu-layout.js";

const D = [
  { cat: "Byggeri", items: [{ tool: "tegning", html: "T" }, { tool: "bolig", html: "B" }, { tool: "build", html: "Be" }] },
  { cat: "Rengøring", items: [{ tool: "firma", html: "F" }, { tool: "rengtilbud", html: "R" }] },
];

test("menu: standard uden tilpasning", () => {
  assert.deepEqual(applyLayout(D, {}).map((c) => [c.cat, c.items.map((i) => i.tool)]), [["Byggeri", ["tegning", "bolig", "build"]], ["Rengøring", ["firma", "rengtilbud"]]]);
});

test("menu: flyt mellem kategorier, skjul og gendan", () => {
  const lay = {};
  moveTool(lay, applyLayout(D, lay), "firma", "Byggeri", 0);
  let r = applyLayout(D, lay);
  assert.deepEqual(r[0].items.map((i) => i.tool), ["firma", "tegning", "bolig", "build"]);
  assert.deepEqual(r[1].items.map((i) => i.tool), ["rengtilbud"]);
  hideTool(lay, "build"); r = applyLayout(D, lay);
  assert.ok(!r[0].items.some((i) => i.tool === "build"));
  showTool(lay, "build"); assert.ok(applyLayout(D, lay)[0].items.some((i) => i.tool === "build"));
  // nyt værktøj i en opdatering dukker op i sin standardkategori
  const D2 = [{ ...D[0], items: [...D[0].items, { tool: "ny", html: "N" }] }, D[1]];
  assert.ok(applyLayout(D2, lay)[0].items.some((i) => i.tool === "ny"));
  // en tom kategori forsvinder, når alt er flyttet ud
  moveTool(lay, applyLayout(D, lay), "rengtilbud", "Byggeri", 99);
  assert.equal(applyLayout(D, lay).length, 1);
});

test("menu: egne genveje", () => {
  const c = makeShortcut({ label: "Dagens rute", kind: "ask", value: "lav dagens rengøringsrute" });
  const r = applyLayout(D, { custom: [c] });
  assert.equal(r[r.length - 1].cat, "Mine genveje");
  assert.equal(r[r.length - 1].items[0].custom.label, "Dagens rute");
  assert.throws(() => makeShortcut({ label: "X", kind: "url", value: "http://ikke-sikker.dk" }), /https/);
  assert.throws(() => makeShortcut({ label: "", kind: "ask", value: "x" }), /navn/);
  assert.ok(Object.keys(DOCK_CHOICES).length >= 6);
});

test("menu: Teknik får sin egen del én gang, også når man selv har indrettet menuen", () => {
  const N = "Teknik og reparation", T = [{ cat: "Web og apps", items: [{ tool: "code", html: "" }] }, { cat: N, items: ["teknik", "teknikfejl", "teknikviden"].map((tool) => ({ tool, html: "" })) }, { cat: "Skab og undersøg", items: [{ tool: "intel", html: "" }] }];
  const lay = { catOrder: ["Web og apps", "Skab og undersøg"], order: { "Skab og undersøg": ["teknik", "intel"] }, hidden: ["teknik"] };
  assert.equal(pinTeknik(lay), true);
  assert.deepEqual(applyLayout(T, lay).map((c) => [c.cat, c.items.length]), [["Web og apps", 1], [N, 3], ["Skab og undersøg", 1]]);
  hideTool(lay, "teknikviden");
  assert.equal(pinTeknik(lay), false);                       // derefter bestemmer brugeren selv
  assert.equal(applyLayout(T, lay)[1].items.length, 2);
  assert.ok(DOCK_CHOICES.teknik);
});
